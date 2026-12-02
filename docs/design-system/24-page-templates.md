# 24. Page Templates

Status: Accepted (design-system v2)
Last updated: 2026-09-29
Depends on: [05-layout-grid.md](05-layout-grid.md), [11-navigation.md](11-navigation.md), [12-tables.md](12-tables.md), [13-filters-search.md](13-filters-search.md), [15-data-visualization.md](15-data-visualization.md), [23-application-patterns.md](23-application-patterns.md). Product sources: [20-frontend-specification.md](../20-frontend-specification.md) section 5, [15-seo-ai-correlation.md](../15-seo-ai-correlation.md), [27-cost-model.md](../27-cost-model.md).

Every screen is built from one of seven templates. A template fixes the regions, their order, their sizes and their scroll behavior; the screen fills them with content. A screen that needs a region no template has is a design-system change ([00-design-principles.md](00-design-principles.md) section 7).

## 1. Reading the wireframes

- Wireframes are schematic: they show information architecture and component placement, not visual design. Sizes in the region tables are authoritative; the drawings are not to scale vertically.
- Horizontal scale is about 12 px per character. Full-shell drawings are 120 characters wide (1440 px viewport). Screen drawings in section 9 omit the sidebar and top bar (shown once in 9.1) and are 104 characters wide: the 1,232 px main column at 1440 (208 px sidebar). Inspector columns are drawn about 40 to 50 characters wide for legibility; the real inspector is a 640 px card by default (480 to 960 px) that lays over the page, and the table keeps its width ([16-drawers-dialogs-popovers.md](16-drawers-dialogs-popovers.md) section 2.2).
- Metric strips are drawn with three text rows (label, value, context) for legibility. The built strip is one 76 px panel with two rows: the context follows the delta on the value row ([23-application-patterns.md](23-application-patterns.md) section 2).
- Screen drawings in section 9 draw the filter bar directly under the title block. When a page has a metric strip, the built page places the strip between the title block (or tabs) and the filter bar, 16 px from each ([23-application-patterns.md](23-application-patterns.md) section 3.1).
- `[Label]` is a button, `[Label v]` a menu or select, `[Field: Value x]` a filter chip, `(i)` a `MetricInfo` trigger, `[x]` a checked checkbox, `[ ]` unchecked, `~~~` a chart area, `###` a bar, `{Name}` a highlighted mention.
- Sample values come from the Northwind CRM demo project (1,000 tracked keywords, 250 core prompts, ChatGPT, Gemini and AI Mode, AI Overview from SERP checks, competitors HubSpot, Pipedrive, Zoho, Freshsales, Salesforce).
- Routes follow [11-navigation.md](11-navigation.md) section 1 (project-scoped paths such as `/seo/rankings`).

## 2. Template selection

| Template | Job | Screens |
|---|---|---|
| T1 Analytics overview | Summarize a scope across channels and point to where to look | Overview, AI Visibility Overview, Costs |
| T2 Data table | Scan, filter, sort, compare and act on many records of one type | Rankings, Keywords, Pages list, Prompts, Citations, Sources, Competitors (tables), Topics, Alerts events, Operations runs |
| T3 Detail | Study one object in depth | Keyword Detail, Prompt Detail, Page Intelligence, Panel detail, Run detail |
| T4 Settings | Configure a project or workspace | Project and workspace settings, alert rule editor, entity editor |
| T5 Integration | Connect and monitor one external data source | Search Console, Bing, GA4, Cloudflare, file imports |
| T6 Discovery | Triage candidates into tracked objects | Discover: Keywords, Prompts, Opportunities; Competitor candidates |
| T7 Auth | Get a person into the product, or back in | Sign in, second factor, password reset, email verification, invitation (section 11) |

The SEO and AI Matrix is a T2 variant with a chart region between the header and the table (section 9.9).

## 3. T1 Analytics overview

**Purpose.** Answer "what changed and where should I look" for a project, a channel or the workspace's spend, in one scroll. It summarizes; it does not list records beyond short, capped lists.

```text
| Sidebar 208 px   | Top bar 52 px: breadcrumb, search, date range, location, alerts, theme, help, user                |
+------------------+---------------------------------------------------------------------------------------------------+
|                  | PageHeader: title, meta line (freshness per channel), actions                                     |
|                  +---------------------------------------------------------------------------------------------------+
|                  | Notice region (only when present): SetupChecklist, CollectionProgress, partial data               |
|                  +---------------------------------------------------------------------------------------------------+
|                  | S1 MetricStrip md: 6 headline metrics (SEO items, group divider, AI items)                        |
|                  +---------------------------------------------------------------------------------------------------+
|                  | FilterBar: compare, chips (date range and location are in the top bar)                            |
|                  +---------------------------------------------------------------------------------------------------+
|                  | S2 ChartFrame: main trend (280 px)                           | Side list (360 px)                 |
|                  | ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~   | short ranked list or               |
|                  | ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~   | distribution                       |
|                  +--------------------------------------------------------------+------------------------------------+
|                  | S3 Cross-channel summary (QuadrantSummary)      | or second panel                                 |
|                  +-------------------------------------------------+-------------------------------------------------+
|                  | S4 ChangeFeed: Key changes (max 8)              | Opportunities (max 5)                           |
|                  +-------------------------------------------------+-------------------------------------------------+
|                  | S5 Channel detail table                         | Competitor table                                |
```

| Region | Component | Height | Behavior |
|---|---|---|---|
| Page header | `PageHeader` without tabs; the filter bar follows S1 | 92 px from the top bar to the first block ([23-application-patterns.md](23-application-patterns.md) section 3.2) | Scrolls with the page |
| Notice region | `SetupChecklist` (40 px collapsed), `CollectionProgress` notice, partial-data `Banner` | 0 when empty | Present only when there is something to act on |
| S1 Headline | `MetricStrip` `md` (one panel) | 76 px | Items link to the filtered table that lists their members |
| S2 Main trend | `ChartFrame` 280 px plus 360 px side column (`grid-cols-[minmax(0,1fr)_360px]`) | about 360 px with frame | Stacks below 1280 px |
| S3 Summary | `QuadrantSummary` (2 x 2 `MetricCard`) or two equal panels | about 220 px | Quadrant click opens the Matrix filtered to it |
| S4 Changes | `ChangeFeed` and an opportunities list (`OpportunityStatus` rows) in two equal panels | up to 8 rows | Each item links to evidence |
| S5 Detail | Two equal panels with `SimpleTable` or capped `DataTable` (10 rows) | up to 10 rows | "View all" to the T2 screen |

Rules: at most 5 major sections (S1 to S5). Sections and side-by-side panels are separated by 16 px (`gap-4`, the gap between page blocks); each panel is a `surface` panel with a 1 px `border`, 8 px radius, 16 px padding and a 48 px title row (`type-section-title`); panels are never nested. No section repeats a metric shown in S1.

**Customization.** T1 pages are customizable ([23-application-patterns.md](23-application-patterns.md) section 18, [ADR-DS-021](adr/ADR-DS-021-customizable-layouts.md)). This template and the wireframes in section 9 describe the **built-in default**: what a person sees until they, or an admin through a team default, change it. S1 is the `numbers` zone (0 to 6 headline numbers) and S2 to S5 are the `cards` zone (up to 12 cards on a 12-column grid with preset widths). The two rules above ("at most 5 major sections", "no section repeats a metric shown in S1") bind built-in defaults; a customized page is bound by the limits of the zones instead. The header, the notice region and the filter bar are not customizable.

**Components used:** `PageHeader`, `FilterBar`, `MetricStrip`, `ChartFrame`, `QuadrantSummary`, `ChangeFeed`, `OpportunityStatus`, `SimpleTable`, `DataTable` (capped), `FreshnessIndicator`, `SetupChecklist`, `CollectionProgress`, `EmptyState`.

**States.**

| State | Behavior |
|---|---|
| First load | Every section renders its skeleton at final height; SEO and AI sections load independently (separate requests) |
| Before first collection | `SetupChecklist` expanded, S1 items show `Pending` with the first check time; S2 to S5 show one `EmptyState` sentence each ("First results after Sep 30, 02:00") |
| One channel not enabled | Its S1 items and panels are absent (not disabled); the header meta names only the enabled channel |
| Partial data | Warning `Banner` in the notice region with the affected scope and a link to the run |
| Filtered to zero | Not applicable: overview filters narrow scope but sections always show a value or an explicit unknown state |

**URL state:** `win`, `from`, `to`, `cmp`, `loc`, `eng`, `topic`, plus `stats` when a statistics panel is open. No `inspect` except for alert events and competitors opened from lists.

**Responsive:** below 1280 px, S2 to S5 stack to one column; S1 wraps to two rows ([23-application-patterns.md](23-application-patterns.md) section 2.3). Below 768 px, charts are 200 px tall and 180 px below a 480 px container ([19-responsive-behavior.md](19-responsive-behavior.md) section 8); tables in S5 show their first two columns plus the value column.

## 4. T2 Data table

**Purpose.** Work with many records of one type: scan, filter, sort, compare, select, act, and inspect one record without losing the list.

**Header (decided 2026-11-02).** The wireframe stacks the title block, strip and filter bar for reading. Built, they are one 36 px toolbar row: title and meta, an inline `MetricStrip` ([23-application-patterns.md](23-application-patterns.md) section 2.8), the `FilterBar` with the view switch, and the actions. The table toolbar then starts about 60 px below the top bar and a 900 px screen shows 20 rows at 32 px instead of 14 ([04-spacing-density.md](04-spacing-density.md) section 3). Every other template follows the same rule: no separate filter row and no panel summary where one line carries it.

**As built (compact header unified, WP-74, 2026-11-14):** `PageToolbar` (`components/app/page-toolbar/`) provides the shared one-row compact header pattern across Overview, Citations, Topics and Prompts, and future analytical pages. Page chrome above data collapses to a single slim 36 to 40 px row directly below the breadcrumb, using an accessible visually hidden `h1`, inline stat chips (`StatChip` or `MetricStrip size="inline"`), inline tabs, filter bar with active chips, status chips (`StatusChip`), and trailing actions. First table row or card starts within 140 px below the breadcrumb.

```text
| Sidebar          | Top bar 52 px                                                                                     |
+------------------+----------------------------------------------------------+----------------------------------------+
|                  | PageHeader: title [View v]  [Sec] [Sec] [...] [Primary]  | InspectorHeader (sticky)               |
|                  | meta: Updated 12m ago · 1,000 tracked keywords           | name, actions, badges, type, freshness |
|                  | Tabs (optional, 44 px)                                   | Tab   Tab   Tab   Tab (44 px underline)|
|                  +----------------------------------------------------------+----------------------------------------+
|                  | MetricStrip md (optional, 76 px)                         | MetricStrip sm (key-value grid)        |
|                  +----------------------------------------------------------+                                        |
|                  | FilterBar: scopes, chips, [+ Filter]                     |                                        |
|                  +----------------------------------------------------------+----------------------------------------+
|                  | Toolbar 48: [Search /]  412 keywords  [Density] [Cols]   | InspectorSection                       |
|                  +----------------------------------------------------------+ chart 180 px                           |
|                  | Header row 40 (sticky)                                   |                                        |
|                  +----------------------------------------------------------+----------------------------------------+
|                  | Row 40                                                   | InspectorSection                       |
|                  | Row 40 (active: inset bar, surface-selected)             | SimpleTable, max 10 rows               |
|                  | Row 40                                                   |                                        |
|                  | ...                                                      |                                        |
|                  +----------------------------------------------------------+----------------------------------------+
|                  | Footer 48: 1 to 200 of 12,480 · Updated 12m ago  [<] [>] | Footer (edit mode only)                |
```

| Region | Component | Height | Behavior |
|---|---|---|---|
| Page header | `PageHeader` with `SavedViewMenu`, optional tabs; the filter bar follows the strip when there is one | Top bar to first block: 92 px (strip first), 144 px (filter bar first), 196 px with tabs ([23-application-patterns.md](23-application-patterns.md) section 3.2) | Fixed; does not scroll |
| Metric strip | `MetricStrip` `md` | 76 px plus the 16 px block gap | Optional; summarizes the filtered scope (not the page); sits between the header and the filter bar; fixed above the table |
| Table toolbar | `DataTable` toolbar: the title row of the table panel, 32 px `sm` controls; replaced by the bulk bar when rows are selected | 48 px | Table search, row count, density, columns, export |
| Table | `DataTable` inside a panel (1 px `border`, 8 px radius): 40 px header row on `surface-subtle` with 1 px dividers between header cells, 32 px rows (Compact, the default; 40 px in Default density) | Fills remaining height | Body is the scroll container; header sticks; identity column pinned |
| Footer | `TableFooter`: count and freshness; range text ("1 to 200 of 12,480") with 32 px previous and next buttons only in server mode, no page numbers ([12-tables.md](12-tables.md) section 12) | 48 px | Sticky at the bottom of the table region |
| Inspector | `Inspector` (640 px by default) with `InspectorHeader` (44 px underline tabs at its bottom), `MetricStrip` `sm` as the first section, `InspectorSection`; footer in edit mode only ([16-drawers-dialogs-popovers.md](16-drawers-dialogs-popovers.md) section 2.1) | Fixed card below the top bar, 12 px from the right and bottom edges | Lays over the page and never resizes it; a full-width sheet below 900 px ([05-layout-grid.md](05-layout-grid.md) section 6) |

Vertical budget at 1440 x 900 without tabs: top bar 52, header offset 20, title block 56, strip 76, filter bar 36, three 16 px gaps, table toolbar 48, table header 40 and footer 48 leave 476 px, which is 14 rows at 32 px (Compact, the default) or 11 rows at 40 px (Default density).

**Components used:** `PageHeader`, `SavedViewMenu`, `FilterBar`, `FilterChip`, `MetricStrip`, `DataTable` with cells from [12-tables.md](12-tables.md) section 6, `TableFooter`, `Pagination` (server mode), `Inspector`, `InspectorHeader`, `InspectorSection`, `SimpleTable`, `ChartFrame` (inspector variant), `TriageToast` for reversible bulk actions.

**States.** Loading, refetch, empty, filtered-to-zero and error follow [12-tables.md](12-tables.md) section 7 and [17-empty-loading-error-states.md](17-empty-loading-error-states.md). The header, filter bar and table header stay visible in every state. An inspector open on a record that the new filter excludes stays open with the notice "Hidden by the current filters".

**URL state:** all filter keys, `q`, `sort`, `view`, `tab`, `by`, `inspect`, `itab`, `stats`.

**Responsive:** column tiers by viewport width ([19-responsive-behavior.md](19-responsive-behavior.md) section 6.1; section 9.3 shows the sets), the inspector lays over the page at every width from 900 px and is a full-width sheet below 900 px, filter bar collapses to "Filters (3)" below 768 px.

## 5. T3 Detail

**Purpose.** Study one object: its history, its evidence, its related objects. Reached from "Open page" in the inspector header, Cmd/Ctrl+click, alerts and shared links.

```text
| Sidebar          | Top bar 52 px                                                                                     |
+------------------+---------------------------------------------------------------------------------------------------+
|                  | DetailPageHeader: object name (h1)                       [Sec] [Sec] [...] [Primary]              |
|                  | meta: object facts · freshness                                                                    |
|                  | FilterBar: compare (object-level filters only)                                                    |
|                  +---------------------------------------------------------------------------------------------------+
|                  | MetricStrip md (object key metrics) or up to 4 MetricCards                                        |
|                  +---------------------------------------------------------------------------------------------------+
|                  | Local tabs (only when justified, 44 px underline)                                                 |
|                  +---------------------------------------------------------------------------------------------------+
|                  | Evidence column (8 of 12)                                         Right rail (4 of 12)            |
|                  | +-------------------------------------------------------------+   +-----------------------------+ |
|                  | | Primary trend: ChartFrame 240 px                            |   | Rail panel: short list      | |
|                  | | ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~ |   | 32 px rows                  | |
|                  | | ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~ |   +-----------------------------+ |
|                  | +-------------------------------------------------------------+   +-----------------------------+ |
|                  | +-------------------------------------------------------------+   | Rail panel: status or       | |
|                  | | Observations / history (table)                              |   | distribution                | |
|                  | +-------------------------------------------------------------+   +-----------------------------+ |
|                  | +-------------------------------------------------------------+   +-----------------------------+ |
|                  | | Related entities, secondary evidence                        |   | Events (EventTimeline)      | |
|                  | +-------------------------------------------------------------+   +-----------------------------+ |
```

| Region | Component | Height | Behavior |
|---|---|---|---|
| Object header | `DetailPageHeader` ([16-drawers-dialogs-popovers.md](16-drawers-dialogs-popovers.md) section 3): `h1` is the object name (keyword text, prompt in quotes, URL path) in `type-page-title`; meta line holds the object facts | 116 px from the top bar to the strip; 168 px with a filter bar (the back link line adds 24 px, [23-application-patterns.md](23-application-patterns.md) section 3.2) | Scrolls with the page |
| Key metrics | `MetricStrip` `md`, or up to 4 `MetricCard` when one metric per channel is the point of the page ([23-application-patterns.md](23-application-patterns.md) section 2.5) | 76 px or about 120 px | Deltas follow the page's compare setting |
| Local tabs | `Tabs` `variant="underline"`, 16 px below the strip | 44 px | Only when justified (below); they switch the grid content, not the header or strip |
| Grid | 12-column grid (`grid grid-cols-12 gap-4`): evidence column `col-span-8`, right rail `col-span-4`, both starting 16 px below the tabs (or the strip) | Content | Each column stacks its panels with 16 px gaps (`flex flex-col gap-4`); the two columns scroll with the page and are not sticky |
| Primary trend | `ChartFrame` 240 px, first panel of the evidence column | about 320 px | Legend toggles overlays (competitors, events, deep checks) |
| Evidence panels | Panels in the evidence column holding `DataTable` (capped) or `SimpleTable` | Content | "View all" opens the relevant T2 screen filtered to this object |
| Right rail | Stacked panels of short content: status per engine, feature presence, recent events. Each panel has a 48 px title row; tables inside are 32 px rows (`h-row-compact`) | Content | Short lists and status panels only; long tables and wide charts go in the evidence column |
| Events | `EventTimeline` ([18-notifications-alerts.md](18-notifications-alerts.md) section 7) as the last rail panel | Content, latest 50 events, then "Show older events" (32 px `secondary` `sm`) | |

**Tabs only where justified.** A detail page gets local tabs only when a group of content (a) needs its own controls (a date picker for snapshots, a compare mode), or (b) answers a different question (diagnostics), or (c) would push the default content below 3 screen heights. Otherwise one scrolling page with section headings is faster to scan and search with Cmd/Ctrl+F.

**Components used:** `DetailPageHeader`, `MetricStrip`, `MetricCard`, `ChartFrame`, `DataTable`, `SimpleTable`, `EventTimeline`, `SEOAIStatus` (`inline`), evidence viewer components, `StatisticsPanel`.

**States.** Object not found: a full-width `EmptyState` "This keyword is no longer tracked" with a link to the list. Archived object: `Archived` neutral badge in the meta line, actions reduced to "Restore". Sections with no data show one sentence each ("No URL changes in the last 90 days") so absence is visible.

**URL state:** path identifies the object; `tab`, `win`, `cmp`, `obs`, `vs`, `stats`.

**Responsive:** below 1280 px the grid becomes one column: the rail panels follow the evidence panels in the same order; below 768 px tabs become a scrollable tab row and tables show identity plus one value column.

## 6. T4 Settings

**Purpose.** Change configuration with clear consequences: cost, re-derivation, version boundaries.

```text
| Sidebar          | Top bar 52 px                                                                                     |
+------------------+---------------------------------------------------------------------------------------------------+
|                  | PageHeader: Settings (title block only, 92 px to the first block)                                 |
|                  +---------------------------------------------------------------------------------------------------+
|                  | Local nav 200   | Section title (type-section-title)                                              |
|                  | Your account    | One-sentence description (type-meta)                                            |
|                  |  Profile        |                                                                                 |
|                  |  Security       |                                                                                 |
|                  |  Preferences    |                                                                                 |
|                  | Project         |                                                                                 |
|                  |  General        |                                                                                 |
|                  |  Entities       | Field group: label 6 px control, helper text                                    |
|                  |  Domains        | [Control 36 px                      ]                                           |
|                  |  Taxonomy       |                                                                                 |
|                  |  Engines        | Field group                                                                     |
|                  |  Schedules      | [Control                            ]                                           |
|                  |  Alert rules    |                                                                                 |
|                  |  Retention      | Consequence notice: estimate delta, re-derivation scope                         |
|                  | Workspace       |                                                                                 |
|                  |  General        |                                                                                 |
|                  |  Members        |                                                                                 |
|                  |  API keys       +---------------------------------------------------------------------------------+
|                  |  Budgets        | Save bar (sticky when dirty): 3 changes    [Discard] [Save changes]             |
```

| Region | Component | Size | Behavior |
|---|---|---|---|
| Header | `PageHeader`, title only | 92 px to the first block | Scrolls |
| Local navigation | `SettingsNav` (32 px items, sidebar styling, [11-navigation.md](11-navigation.md) section 5) | 200 px wide | Sticky; current item `aria-current="page"` |
| Form column | Form sections from [10-forms.md](10-forms.md) | 640 px max (`max-w-form`) | Left-aligned next to the navigation; empty space stays to the right |
| Consequence notice | `Banner` (info or warning) | Content | Required when a change affects cost, history or other users |
| Save bar | `SaveBar` | 56 px | Appears when the form is dirty; sticky at the bottom of the form column; "Discard" `ghost`, "Save changes" `primary` |

**Save behavior.**

| Change type | Behavior |
|---|---|
| Form section with several fields | Explicit save through the save bar; leaving with unsaved changes asks "Discard unsaved changes?" with "Keep editing" and "Discard changes" ([10-forms.md](10-forms.md) section 13.2) |
| A single switch with no cost, history or permission effect (for example "Show favicons") | Applies immediately; no toast, no save bar (the switch position is the confirmation, [10-forms.md](10-forms.md) section 13.3) |
| Anything that changes cost (engines, replicates, schedules, depth) | Save bar shows the monthly estimate delta ("+$42.10 per month, estimate") before save |
| Anything that re-derives history (aliases, entity domains) | Confirmation dialog naming the scope ("Re-derives the last 90 days; charts will show a version boundary") |
| Destructive (delete project, remove member) | Separate "Danger zone" section at the end, `destructive` buttons opening an `AlertDialog`. Only project or workspace deletion requires typing the slug; removing a member is a normal confirmation ([16-drawers-dialogs-popovers.md](16-drawers-dialogs-popovers.md) section 4.5) |

**Components used:** `PageHeader`, `SettingsNav`, form components ([10-forms.md](10-forms.md)), `Banner`, `SaveBar`, `DataTable` for list-type settings (members, API keys, alert rules), dialogs ([16-drawers-dialogs-popovers.md](16-drawers-dialogs-popovers.md)).

**States:** read-only for roles without permission (fields render as read-only text, save bar never appears, one `Banner` names the missing permission); saving (primary button loading after 400 ms); server validation errors map to fields and the save bar reads "2 errors".

**URL state:** path per section (`/settings/engines`); no query state except `inspect` on list-type sections.

**Responsive:** below 1024 px the local navigation becomes a `Select` above the form; the form column takes full width.

## 7. T5 Integration

**Purpose.** Connect one external source, show exactly what it can access, configure it, and make sync health and errors visible.

```text
| Sidebar          | Top bar 52 px                                                                                     |
+------------------+---------------------------------------------------------------------------------------------------+
|                  | PageHeader: Google Search Console        [Sync now] [...] [Reconnect]                             |
|                  | meta: Connected · Last sync 38m ago                                                               |
|                  | Tabs: Search Console   Bing   GA4   Cloudflare   Imports                                          |
|                  +---------------------------------------------------------------------------------------------------+
|                  | S1 Connection: status, account, property, connected by, since                                     |
|                  +---------------------------------------------------------------------------------------------------+
|                  | S2 Access (scopes in plain language)            | S3 Configuration (form fields)                  |
|                  +-------------------------------------------------+-------------------------------------------------+
|                  | S4 Sync status: MetricStrip md (last sync, coverage, rows, next sync)                             |
|                  | Sync history: EventTimeline or DataTable (runs)                                                   |
|                  +---------------------------------------------------------------------------------------------------+
|                  | S5 Errors: DataTable of sync errors (empty state when none)                                       |
```

| Region | Component | Height | Behavior |
|---|---|---|---|
| Header | `PageHeader` with source tabs (`TabNav`, one per connected or available source) | 196 px to the first block | Primary action is the one that fixes the current state: "Connect" (not connected), "Reconnect" (re-auth required), otherwise none |
| S1 Connection | `ConnectionStatus`: `StatusBadge` (Connected, Re-auth required, Revoked, Not connected), account, property, connected by, connected since | 1 to 3 lines | A `Banner` "Sync paused since Sep 21: reconnect to resume" when re-auth is required |
| S2 Access | `ScopeList`: each scope as a sentence ("Read search performance for sc-domain:northwind.com"), read-only | Content | Never shows raw OAuth scope strings except in a tooltip |
| S3 Configuration | Form fields, save bar per T4 | Content | Property picker, backfill range, query matching checkbox (booleans in save-bar forms are checkboxes, [10-forms.md](10-forms.md) section 13.2) |
| S4 Sync status | `MetricStrip` `md`: Last sync, Coverage (days with data over days in window), Rows imported, Next sync; history below | 76 px plus list | Provisional days labeled |
| S5 Errors | `DataTable` of errors (time, kind, message escaped, count, action) | Content | Empty: "No sync errors in the last 30 days" |

**Components used:** `PageHeader`, `TabNav`, `ConnectionStatus`, `StatusBadge`, `StatusDot` (in lists only), `ScopeList`, `Banner`, form components, `SaveBar`, `MetricStrip`, `EventTimeline`, `DataTable`.

**States:** Not connected (S1 shows what the source adds and a "Connect" primary; S2 lists requested access before OAuth; S3 to S5 absent), Connecting (top-level navigation to the OAuth start, returns to a property picker), Backfilling (`CollectionProgress` in the meta line with "Backfilling: 212 of 480 days"), Re-auth required, Revoked, Disconnected with or without data deletion.

**URL state:** path per source (`/integrations/google`); `win` for sync history.

**Responsive:** S2 and S3 stack below 1280 px.

## 8. T6 Discovery

**Purpose.** Triage candidates (keywords, prompts, competitors, opportunities) quickly and honestly: every candidate shows where it came from and why it is suggested, and nothing becomes tracked without an explicit promotion.

```text
| Sidebar          | Top bar 52 px                                                                                     |
+------------------+----------------------------------------------------------+----------------------------------------+
|                  | PageHeader: Discover [View v]         [...] [Generate]   | Inspector: evidence panel              |
|                  | meta: Updated 3h ago · 24 new candidates                 | candidate text                         |
|                  | Tabs: Keywords 24   Prompts 12   Opportunities           | source, suggested because              |
|                  | FilterBar: [+ Filter] (source, status, intent, volume)   |                                        |
|                  +----------------------------------------------------------+----------------------------------------+
|                  | Toolbar: [New 24][Accepted][Snoozed][Rejected] [Search /]| MetricStrip sm                         |
|                  +----------------------------------------------------------+----------------------------------------+
|                  | Header row                                               | Evidence sections                      |
|                  +----------------------------------------------------------+ (source detail, SERP or answer         |
|                  | Row 40 (Comfortable density): candidate, source chips,       | examples, near duplicates)             |
|                  |   evidence line in type-meta                             |                                        |
|                  | Row 40                                                   +----------------------------------------+
|                  | ...                                                      | Footer: [Reject] [Snooze] [Accept]     |
```

| Region | Component | Height | Behavior |
|---|---|---|---|
| Header | `PageHeader` with count tabs | 196 px to the first block | Primary action is "Generate" on Prompts (opens the generator), none on Keywords |
| Status control | `SegmentedControl` `sm` in the table toolbar: New, Accepted, Snoozed, Rejected (counts on New only) | 32 px | Writes `status=`; each status is its own list |
| Table | `DataTable` in Comfortable density (40 px rows, set by the screen because it needs two lines; the second line carries the evidence summary, [04-spacing-density.md](04-spacing-density.md) section 3) | Fills | Single-key triage `a`, `r`, `s` on the focused row ([23-application-patterns.md](23-application-patterns.md) section 10) |
| Evidence panel | `Inspector` with candidate header, `MetricStrip` `sm`, evidence sections | Full height | Footer holds Reject (`ghost`), Snooze (`secondary`), Accept (`primary`) |
| Bulk bar | Replaces the toolbar on selection | 48 px | Accept, Snooze, Reject, then Assign group, Tags, Topic, then "Promote to tracked" (opens a dialog with quota and cost) |

**Components used:** `PageHeader`, `FilterBar`, `SegmentedControl`, `DataTable`, `Inspector`, `TriageToast`, `OpportunityStatus` (Opportunities tab), `ResponsePreview` (prompt candidates with an observed source), dialogs.

**States:** empty New list ("No new keyword candidates. Discovery runs every Monday."), all triaged (same empty state with the count triaged this week), generator running (`CollectionProgress` in meta), optimistic failure (row returns with warning icon).

**URL state:** `tab` (as path segment), `status`, filters, `q`, `sort`, `inspect`, `view`.

**Responsive:** below 1280 px the evidence panel overlays; below 768 px rows collapse to two-line list items and triage uses the row "More" menu.

## 9. Screen wireframes

The wireframes below define structure. For the finished visual quality of sections 9.2 to 9.7, see the high-fidelity screens in [reference/README.md](reference/README.md); where a reference image and a wireframe disagree, the wireframe wins.

### 9.1 Application shell

```text
| [N] Northwind  v | ⌂ > Northwind CRM > Rankings  [Search  ⌘K] [Cal 28 days v] [Pin US v] [Bell 3] [◐] [?] [AB]       |
+------------------+----------------------------------------------------------+----------------------------------------+
| Overview         | Rankings [View: Top 10 losses v] [Import] [...] [Add]    | best crm for startups [^][v][...][⤢][x]|
| Matrix           | Updated 12m ago · 1,000 tracked keywords                 | [US · Desktop] [Depth 20]              |
|                  |                                                          | Keyword · 12m ago           [Check now]|
| SEO              | Tracked 1,000 | Top 10 301 | Avg rank 9.1                | Overview   SERP   AI   Timeline        |
|  > Rankings      | [vs prev v] [Desktop v] [Tag: crm x] [+ Filter]          +----------------------------------------+
|    Keywords      +----------------------------------------------------------+ Rank 3 ↑5     | Best rank 2            |
|    Pages         | [Search /]  1,000 keywords  [Density v] [Cols]           | Avg rank 4.6  | Volume 12,400          |
|                  +----------------------------------------------------------+----------------------------------------+
| AI Visibility    | Keyword              Rank   Δ   Ranking URL     Vol      | Rank history, 30 days                  |
|    Overview      +----------------------------------------------------------+ ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~ |
|    Prompts       | best crm for startups   3  ↑5   /blog/best-crm   12,400  | ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~ |
|    Citations     | crm software small biz  7  ↓1   /pricing         33,100  +----------------------------------------+
|    Sources       | hubspot alternatives   14  ↓6   /compare/hubspot  8,100  | Ranking URL                            |
|                  | crm pricing           >20  Lost (none)              880  | /blog/best-crm-startups                |
| Competitors      | ...                                                      | Target /pricing · Mismatch             |
|                  +----------------------------------------------------------+----------------------------------------+
| Discover      24 | 1,000 keywords · Updated 12m ago                         | (footer only in edit mode)             |
|                  |                                                          |                                        |
| Reports          |                                                          |                                        |
| Integrations     |                                                          |                                        |
| Settings         |                                                          |                                        |
|                  |                                                          |                                        |
| Last run 06:12   |                                                          |                                        |
| [<<] Collapse    |                                                          |                                        |
```

`⌂` is the `House` icon for the project root and `>` the `ChevronRight` separator; `[Cal 28 days v]` and `[Pin US v]` are the top-bar date range and location scope controls. `[⤢]` is the inspector's expand button ("Open page", a 32 px `Maximize2` icon button), `[◐]` the theme menu and `[?]` the help menu. `Prompts` under AI Visibility is the Topics & Prompts item, shortened to fit the drawing; there is no separate Topics item. At 1440 px the Workspace item sits inside the Project menu ([19-responsive-behavior.md](19-responsive-behavior.md) section 3.2). The sidebar groups are separated by 16 px of space, not lines. The metric strip sits between the title block and the filter bar. The key-value grid is drawn on two lines for width.

| Region | Component | Notes |
|---|---|---|
| Sidebar | `Sidebar` (208 px, 56 px collapsed, `sidebar` fill, 1 px `border` right edge) | Workspace and project switcher at top (28 px monogram); 32 px items with 18 px icons; the active item in `surface-selected` with `primary-text` label and icon; 18 items in 3 sections ([11-navigation.md](11-navigation.md) sections 1 and 1.1; in the app, `src/lib/navigation/registry.ts`): Overview, Matrix, SEO (Rankings, Keywords), Website audit (Pages, Issues, Internal links), AI Visibility (Overview, Topics & Prompts, Citations, Sources); Competitors, Discover; Reports, Integrations, Runs, Costs, Settings; Discover count badge; collapse at the bottom (`[`), with the collection status line (`type-label`) above it |
| Top bar | `TopBar` (52 px, `surface`, bottom hairline) | Left: breadcrumb (16 px `House` icon in `foreground-tertiary` for the project root, 14 px `ChevronRight` separators in `foreground-muted`, ancestors in `foreground-tertiary`, current page in `foreground` 500) with the workspace and project menus. Right, 36 px controls 12 px apart: search field that opens the command palette (360 to 440 px, `⌘K` hint box); date range button; location button (both project-wide scope, hidden where they do not apply); notifications; theme menu (moves into the user menu below 1440 px); help menu; 32 px avatar for the user menu ([11-navigation.md](11-navigation.md) section 4, [19-responsive-behavior.md](19-responsive-behavior.md) section 3.2) |
| Page header | `PageHeader` | T2 variant shown |
| Content | Template region | Scroll model per template ([05-layout-grid.md](05-layout-grid.md) section 2.2) |
| Inspector | `Inspector`, 640 px by default, 480 px to 60% of the viewport (960 px at most), one saved width per user ([16-drawers-dialogs-popovers.md](16-drawers-dialogs-popovers.md) section 2.2) | Lays over the page below the top bar, own scroll, sticky header; Escape closes |
| Toasts | `Toaster` | Bottom right of the main column, 360 px; they do not move for an open inspector ([18-notifications-alerts.md](18-notifications-alerts.md) section 3.1) |
| Landmarks | `nav` Primary, `nav` Breadcrumb, `main`, `complementary` | "Skip to content" first focusable |

### 9.2 Overview (T1)

```text
| Overview                                                                  [Create report] [...]      |
| SEO updated 2h ago · AI updated Sep 28, 02:10                                                        |
| [vs previous period v] [Branded: Excluded x] [+ Filter]                                              |
+------------------------------------------------------------------------------------------------------+
| Setup: 7 of 9 steps complete  [==========      ]           [Continue setup] [Show steps]             |
+------------------------------------------------------------------------------------------------------+
| Visibility (i) |Top 10          |AIO citation    |ChatGPT mention |Gemini mention  |AI Mode mention  |
| 31.4% +1.2 pts |301 +14         |38.2% +0.4 pts  |34% +2.1 pts    |29% −0.8 pts    |41% −6.0 pts     |
| vol-weighted   |of 986 checked  |157 of 411      |612 of 1,800    |402 of 1,296    |398 of 980 obs   |
+----------------+----------------+----------------+----------------+----------------+-----------------+
| Visibility and mention rate, 28 days   [Series v] [Table]    | Rank distribution (986 checked)       |
| Sep 1 to Sep 28 · 986 keywords · 250 prompts                 | 1           ##              41        |
| ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~  | 2 to 3      ###             47        |
| ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~  | 4 to 10     ##########     213        |
| ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~  | 11 to 20    #########      187        |
| Small multiples: SEO visibility, ChatGPT, Gemini, AI Mode,   | 21 to 100   ####            84        |
| AI Overview. Method: prompt-weighted, 95% Wilson. (i)        | Not in top 20 ##########   414        |
+--------------------------------------------------------------+---------------------------------------+
| SEO and AI matrix (keywords)      [Open Matrix]  | Not classified                                    |
| AI strong, SEO weak 9 kw| Strong in both   41 kw | Near threshold 133                                |
| 7.1K volume             | 58.2K volume           | Insufficient AI data 57                           |
+-------------------------+------------------------+ Not tracked in location 12                        |
| Weak in both      212 kw| SEO strong, AI weak 84 | Definition: AI presence = equal-weight            |
| 71.0K volume            | 96.4K volume           | mention rate on ChatGPT, Gemini, AIO              |
+--------------------------------------------------+---------------------------------------------------+
| Key changes                 View all 23 changes  | Opportunities                  View all           |
| Needs attention 2                                | Top 3, not cited in AIO   22 kw  31.2K            |
|  AI Mode mention rate −6.0 pts (detectable)  2d  | Top 10, no AI mentions    17 kw  24.8K            |
|  Collection: 12 checks failed Sep 28         1d  | Cited, weak rank           6 pages                |
| Changes 3                                        | Competitor ahead in both  37 kw  52.0K            |
|  Entered top 10: 14 keywords                 3d  | AIO present, not ranking  41 kw  18.3K            |
|  ChatGPT citation rate +3.4 pts (detectable) 5d  |                                                   |
|  New sources: 37 domains                     6d  |                                                   |
| Notices 1                                        |                                                   |
|  Extractor v3 → v4 on Sep 14                15d  |                                                   |
+--------------------------------------------------+---------------------------------------------------+
| AI by engine (core, non-branded)                       | Competitors                  View all       |
| Engine   Mention  Citation  Recommend.  SOV   Own cit. | Entity     SEO SOV  Vis.   AI SOV (CGPT)    |
| ChatGPT  34%      21%       18%         27%   9.1%     | Northwind  18.2%   31.4%   27%              |
| Gemini   29%      14%       15%         24%   6.0%     | HubSpot    24.0%   40.1%   33%              |
| AI Mode  41%      33%       n/a         31%   12.4%    | Pipedrive   9.6%   14.8%   12%              |
| AI Overv. 16%     41%       n/a         22%   14.8%    | Zoho        6.1%    9.9%    8%              |
| Equal-weight average (4 engines): mention 30.0%        |                                             |
```

| Region | Component | Notes |
|---|---|---|
| Header | `PageHeader`, no tabs; meta shows freshness per channel | Secondary "Create report"; no primary |
| Filter bar | Compare; chips for Engine, Topic via "+ Filter"; `Branded: Excluded` default chip. Date range and location are in the top bar | [13-filters-search.md](13-filters-search.md) section 4 |
| Notice | `SetupChecklist` (collapsed) | Only until setup completes |
| S1 | `MetricStrip` `md`, 3 SEO items, group divider, 3 AI items (one per asked engine, never pooled; AI Overview is the third SEO item, "AIO citation rate", and its mention rate is a number the person can add) | Visibility links to Rankings; Top 10 to Rankings `rank=top10`; AI items to Prompts with `eng=` |
| S2 | `ChartFrame` 280 px with metric small multiples (SEO visibility, then one per engine with CI bands, AI Overview last; shared x axis; the frame grows by one 56 px row per series); side list: rank distribution as horizontal bars with counts | Depth note in the side list tooltip: "Top 50 and 100 from deep checks (last 8 days)" |
| S3 | `QuadrantSummary` plus a side list of the unclassified groups and the definition line | Quadrant labels from [15-data-visualization.md](15-data-visualization.md) section 8 |
| S4 | `ChangeFeed` (max 8, grouped by severity) and opportunities list (`OpportunityStatus` rows with count and volume represented) | Each row links to the filtered view |
| S5 | `SimpleTable` "AI by engine" (A1, A2, A5, A7, A8 per engine, equal-weight line only with two or more engines) and capped competitor table | Competitor names with color swatches |

[20-frontend-specification.md](../20-frontend-specification.md) section 5.2 lists 12 SEO tiles. They are distributed here: visibility, top 10 and AIO citation in S1; rank distribution (which carries top 3, top 20 and the full bucket histogram) in S2; equal-weight visibility, average rank and estimated clicks in the Visibility item's inspector and on the Rankings strip.

### 9.2a AI visibility Overview (T1, customizable)

> As built (AI visibility Overview layout review and redesign, WP-75, 2026-11-14, plan `docs/superpowers/plans/2026-11-14-ai-wp-75-overview-layout.md`):
> - First-screen information hierarchy: built-in Default layout answers in sequence: (1) how visible am I (numbers strip), (2) what changed (`ai.change_summary`, full), (3) the trend (`ai.rate_trend_by_engine`, half, and `ai.outcome_mix`, half), (4) sources (`ai.top_domains`, half) and topics (`ai.topic_heatmap`, half), (5) competitors (`ai.share_of_voice`, half, and `ai.competitor_trend`, half), (6) what to do (`ai.key_changes`, half, and `ai.opportunities`, half).
> - Slim empty states: empty and not-ready cards render a compact 56px to 72px banner with title, reason, action button, and accessible sr-only methodology footnote instead of taking a full 240px to 320px box holding one sentence.
> - Adaptive card ordering: ready cards with meaningful data sort first; not-ready and empty cards (needs 2 weeks data, no competitors, no topics) sort to the bottom of the grid automatically.
> - Equal height rows and no ragged bottoms: card frames stretch with `h-full`, `FrameBody` has `flex-1 min-h-0`, and footnotes use `mt-auto` to pin consistently across rows.
> - What changed card dead space: `fitContent` option allows natural height when there are few points, eliminating 70px to 116px dead space gaps above footnotes; duplicate empty sentences replaced with concise summary text.
> - Presets balance: SEO analyst preset uses paired half-width cards for citation metrics, and Topic owner preset pairs engine gap with sample coverage, eliminating ragged bottom edges and lonely half rows.
> - Offscreen card resolution: CardFrame sets `data-card-title` allowing virtual and offscreen cards to be found and scrolled into view for lazy evaluation.

As built by WP-33 (decision D-20 of the AI visibility work: the wireframe of the Overview, copied here). Route `/[workspace]/[project]/ai`, sidebar group AI Visibility, entry Overview. It is the Overview of 9.2 with the AI channel only, the same customization (cards in 12 columns, a numbers zone of up to 6, Start from presets) and a scope bar of its own. Where the inventory (`ai-visibility/inventory/overview-and-charts.md` section 3.3) draws the filter bar above the notice region, this page follows 9.2 and the approved preview: the notice region, then the numbers, then the filter bar.

```text
| AI visibility  [Customizing]                                  [Customize] [Export v] [...]           |
| AI updated Nov 12, 02:10 · 250 prompts · 3 engines                                                   |
+------------------------------------------------------------------------------------------------------+
| (notice region: setup checklist slot, or one Banner, never two)                                      |
+------------------+------------------+------------------+------------------+--------------------------+
| Prompts          | Mention rate     | Mention rate     | Mention rate     |                          |
| 250              | ChatGPT 34%      | Gemini 29%       | AI Mode          |  0 to 6 numbers          |
| in 13 topics     | 612 of 1,800     | 402 of 1,296     | Not asked        |                          |
+------------------+------------------+------------------+------------------+--------------------------+
| [vs previous period v] [Engines: 3 of 3 v] [Branded: Excluded x] [+ Filter]        (RefetchBar 2 px) |
+------------------------------------------------------------------------------------------------------+
| Card grid, 12 columns, widths third, half, two thirds, full; Add card slot in customize mode         |
+------------------------------------------------------------------------------------------------------+
| Save bar (customize mode only): Undo Redo, Start from, Reset to default, Cancel, Save layout         |
```

| Region | Component | Notes |
|---|---|---|
| Header | `PageHeader` with `titleAddon` (`CustomizingBadge`), `meta`, actions Customize, Export, More | The badge is outside the heading. Actions in this order; Create report joins them with Reports (WP-51) |
| Meta | `FreshnessIndicator`, then the prompts and the engines of the scope | The `PageHeader` rule of 25 holds: freshness first, at most two middle dots. The window is not in the meta: it lives in the top bar and in every tooltip and the export. Freshness is a fact of the project (its newest answer in the last 92 days), so it does not move with the window |
| Notice region | The setup checklist (a slot the route fills, left out where an empty state says the same step), or one `Banner` `placement="region"` | One Banner at a time, in this order: paused schedules or first answers pending, invalid answers, newest valid answer older than 5 days. No banner is a toast |
| Numbers | `NumberStrip` over `MetricStrip` `md` | A number is a link when its destination is live; an engine that is off or outside the filter says so and is never 0 |
| Filter bar | Compare menu, Engines control, `FilterBar` with the Branded chip (default "Branded: Excluded") and "+ Filter" for Topic | Date range and country are in the top bar (13 section 4) |
| Cards | `CustomizableGrid`; a card is a `ChartFrame` | Every card keeps its height through loading, empty, error and refetch |
| Save bar | `LayoutSaveBar` | Part of the screen; closes it |

**Phones.** Below 768 px the page is display only: Customize, the save bar and the `c` shortcut are absent, and the saved layout shows as one column in its order. The filter bar is one Filters button with a count badge that opens a sheet holding the same controls (the window and the country move into it). `e` still opens the Export menu at every width.

**States.** No engine on (or the engines could not be read): a body empty state with the action by role (Settings > Engines with `projects:write`, else "Ask a workspace admin"), and no strip or grid. Engines on and no prompts: a body empty state with "Open Topics and prompts". A country with no prompts: the strip and the grid are replaced by an empty state with "Clear location" and the scope bar stays. Before the first collection or with paused schedules: an info Banner and the strip says "No valid answers" where it has none. Loading: the strip keeps its labels with bars for values and each card its own skeleton at its final height; no spinner. A scope change keeps the values, sets `aria-busy` and shows a 2 px `RefetchBar` under the filter bar after 150 ms. A failed summary: one error row with Retry in place of the numbers while the cards keep their own states. In customize mode a card the project cannot show is a placeholder with its reason, and view mode leaves it out.

### 9.3 Rank Tracker (T2)

Route `/seo/rankings`. Default state with the inspector closed:

```text
| Rankings  [View: Default v]                                    [Import] [Export] [...] [Add keywords]|
| Updated 12m ago · 1,000 tracked keywords                                                             |
| [vs previous period v] [Desktop v] [+ Filter]                                                        |
+------------------------------------------------------------------------------------------------------+
| Tracked        |Top 3           |Top 10          |Top 20          |Average rank    |Visibility (i)   |
| 1,000          |88 +6           |301 +14         |488 +9          |9.1             |31.4% +1.2 pts   |
| 986 checked    |of 986 checked  |of 986 checked  |of 986 checked  |612 ranked      |volume-weighted  |
+----------------+----------------+----------------+----------------+----------------+-----------------+
| [Search keywords /]   1,000 keywords                 [Group: none v] [Density v] [Columns] [Export]  |
+------------------------------------------------------------------------------------------------------+
| [ ] KEYWORD               RANK  Δ     RANKING URL       VOLUME  INTENT   FEATURES AIO        TREND |
+------------------------------------------------------------------------------------------------------+
| [ ] best crm for startups 3     ↑5    /blog/best-crm..  12,400  Commerc. [][][]+2 Cited #2   /\/-  |
| [ ] crm software for sm.. 7     ↓1    /pricing          33,100  Commerc. [][]     Not cited  --\_  |
| [ ] hubspot alternatives  14    ↓6    /compare/hubspot  8,100   Commerc. [][][]   No AIO     \__/  |
| [ ] crm pricing           >20   Lost  (none)            880     Transac. [][]     Not cited  __..  |
| [ ] free crm for startups New         /blog/free-crm    5,400   Informa. []       Pending    ....  |
| [ ] ...                                                                                              |
+------------------------------------------------------------------------------------------------------+
| 1,000 keywords · Updated 12m ago                                                                     |
```

In the drawing, `[]` stands for a SERP feature icon slot, intent badges are shortened to fit the sketch (the UI shows "Commercial"), and the Competitor and Updated columns (priority 4) are hidden at 1440 px (see below).

**Table style (owner decisions of 2026-10-29, [12-tables.md](12-tables.md) sections 3 and 4).** Every table on every screen shown in this section, this table included, uses one house style: body text 12 / 16 px, header labels in capitals (0.04em, tertiary), compact 32 px rows as the default density, and every column left aligned, numbers included (tabular figures). Only the row-actions column is right aligned. The drawings above and below show the sentence-case labels of the source strings; the capitals come from the header style.

**Columns.**

| # | Column | Type ([12-tables.md](12-tables.md) section 5) | Screen default / type min width | Priority ([19-responsive-behavior.md](19-responsive-behavior.md) section 6.2) | Notes |
|---|---|---|---|---|---|
| 0 | (select) | `select` | 40 / 40 | always | Checkbox |
| 1 | Keyword | `keyword` | 280 / 200, flex | 1 (pinned) | Location and device in tooltip; cannibalization and target mismatch icons |
| 2 | Rank | `rank` | 64 / 56 | 1 | `RankCell`: `>20` beyond depth; `Pending` before the first check |
| 3 | Δ | `rankDelta` | 56 / 48 | 1 | `RankDeltaCell`; header tooltip defines the emphasis rule |
| 4 | Ranking URL | `url` | 200 / 180 | 2 | `URLCell`; host hidden (single domain); `+1` when two owned URLs rank |
| 5 | Volume | `volume` | 80 / 72 | 2 | Header "Volume" with `Estimate` badge in the header tooltip |
| 6 | Intent | `badge` | 96 / 88 | 3 | Neutral badge; "Manual" marker when overridden |
| 7 | SERP features | `features` | 120 / 112 | 3 | `SERPFeatureList`, owned in `primary-text` |
| 8 | AI Overview | `aiOverview` | 104 / 96 | 2 | `AIOverviewStatus` |
| 9 | CPC | `currency` | 112 / 96 | 2 | Cost per click in US dollars, two decimals; a provider value for the keyword and country |
| 10 | Competitor | `competitor` | 120 / 120 | 4 | First selected competitor's rank; more competitors via the column chooser |
| 11 | Trend | `sparkline` | 96 / 88 | 2 | Monthly search volume, last 12 months, higher is up, on the row's own scale; a month without a volume breaks the line |
| 12 | Updated | `date` | 104 / 104 | 4 | Stale badge after threshold |
| 13 | (actions) | `actions` | 40 / 40 | always | Row "More" menu |

Column chooser extras (not in the default set): Previous rank, Best rank, Target URL, KD, Absolute rank, Volatility, URL stability, GSC clicks, impressions and average position (labeled GSC), Priority, Group, Tags, additional competitors.

**Width resolution.** [19-responsive-behavior.md](19-responsive-behavior.md) section 6.1 owns the tiers: priority 1 is always visible, priority 2 from 1280 px, priority 3 from 1440 px, priority 4 from 1680 px. Tiers follow the viewport, not the table region, so opening the inspector never hides or reveals columns. When the visible set's default widths exceed the table region, the flex column shrinks to its minimum, then columns shrink toward their minimums; if the set still does not fit, the table scrolls horizontally inside its region with Keyword pinned. Hidden columns stay in the chooser and in the inspector. The resulting sets for this table:

| Viewport | Table region | Visible columns |
|---|---|---|
| 1920 | 1,672 px | All 11 at default width; Keyword grows to its 480 px maximum |
| 1680 | 1,432 px | All 11 (1,400 px at default widths) |
| 1440 | 1,192 px | All except Competitor and Updated (1,176 px) |
| 1440, inspector open | 1,192 px (the inspector lays over the right side, 560 px of the table stays visible at the 640 px default) | Same set as 1440; the table does not reflow and Keyword stays pinned |
| 1280 | 1,032 px | Keyword, Rank, Δ, Ranking URL, Volume, AI Overview, Trend (960 px) |
| 1024 (sidebar collapsed) | 928 px | Keyword, Rank, Δ; Comfortable density adds the secondary line under the keyword ([19-responsive-behavior.md](19-responsive-behavior.md) section 6.6) |
| 768 | 736 px | Keyword, Rank, Δ, as at 1024 |

At 1280 px the inspector lays over the table like at every width, so the table keeps its 1,032 px set and 400 px of it stay visible at the 640 px default ([16-drawers-dialogs-popovers.md](16-drawers-dialogs-popovers.md) section 2.6).

**Grouping.** "Group: none" menu in the toolbar: Keyword group, Topic, Ranking URL, Intent. One level. Group header rows show the group name, keyword count, summed volume and top 10 count; never averaged ranks unless the API supplies them with `n_ranked`.

**Bulk actions.** Add tags, Move to group, Set target URL, Check now (shows remaining manual quota), Create prompts, Export, then after a separator Delete (confirmation with exact count). The bar has no Set priority, Refresh metrics or Archive: priority is set per keyword in the inspector, Refresh metrics is in the More actions menu, and a keyword is archived from its own menu. In the Archived view the bar adds Unarchive before Delete (reversible, `TriageToast` undo; over 100 rows it first confirms with the count, [20-accessibility.md](20-accessibility.md) section 2, WCAG 3.3.4).

**Density.** Compact is the default (owner decision of 2026-10-29). At desktop widths both densities keep one line per row, as the reference screens show: Compact (32 px rows, 14 visible at 1440 x 900) and Default (40 px rows, 11 visible), which a person can choose. Location and device are in the keyword tooltip and the previous rank in the rank tooltip. Below 1280 px, Default density adds a secondary line under the keyword ([19-responsive-behavior.md](19-responsive-behavior.md) section 6.6).

**Inspector.** Keyword inspector per [23-application-patterns.md](23-application-patterns.md) section 4.2 (Overview, SERP, AI, Timeline). `j` and `k` step through rows in the current sort.

| Region | Component | Notes |
|---|---|---|
| Header | `PageHeader` with `titleHidden` (the top bar's breadcrumb already names the page; the `h1` stays for assistive technology), one row: the strip, the Desktop / Mobile switch (icons) and country, the filter bar, then "Updated", More (refresh metrics, manage groups, show archived keywords), Export (Excel workbook with the counts above the table, or the table as CSV) and the primary `sm` split button "Add keywords" with "Import from a file" under its arrow | The archived view is a menu choice with a chip that leaves it; the strip counts the keywords tracked on the device shown |
| Filter bar | Compare scope; chips from [13-filters-search.md](13-filters-search.md) section 4. Date range and location are in the top bar | The Rank filter editor shows bucket counts as facets, which replaces a separate distribution bar |
| Ranking pages popup | The arrow beside a keyword's name opens the best page. On hover and on focus it opens a popup listing every page of the project that ranks for the keyword at the last check, best first, with its rank on the device shown; a count beside the arrow says there is more than one. A page sharing a rank with another is marked a sub-result. The footer gives the time of the check | Data: `include=ranking_urls`, the row's `ranking_urls` ([19](../19-api-specification.md) section 3.6.1), built as a `PreviewCard` ([16](16-drawers-dialogs-popovers.md) section 6.3). **TODO: a detail popup for analysis** (the history of the ranking page, a page's rank over time, the pages of competitors in the same results, cannibalization advice); the hover popup stays short and has no actions |
| Country scope | The Add keywords dialog takes several countries and tracks each keyword in each, on each device; it shows keywords x devices x countries = checks a day, the estimated cost and the plan check before Add. The top bar's country lists only the countries the project has keywords in, with All countries when there is more than one, and is a plain label when there is one. The Filter has Country, with several values as one chip each. A Country column shows when more than one country is in view. No Global: Google has no worldwide search | Rule and cost: [08-seo-keyword-system.md](../08-seo-keyword-system.md) section 3.1.1 |
| Device switch | Two options only, Desktop and Mobile, one at a time (no combined view). Everything on the page is that device's own data: Rank and its change, Clicks, Impressions, SERP features, AI Overview, Trend, Updated, Ranking URL, the strip and the group counts. Volume, KD, CPC and Intent are provider values for the keyword and country and do not change with the device. One Rank column, headed plainly "Rank" (only the export headers it "Rank (Desktop)" or "Rank (Mobile)") | Replaces the paired Desktop and Mobile columns of the As built notes below |
| Clicks and Impressions columns | After Volume, in that order, and CPC sits beside AI Overview. Search Console clicks and impressions in the last 28 days for the keyword, country and devices shown, never an estimate; a group row shows the sums. States: value, `0`, `Pending`, `Not connected` | Source, join and limits: [18-first-party-integrations.md](../18-first-party-integrations.md) section 4.9 (Clicks and impressions) |
| Strip | `MetricStrip` `md`, 6 items for the filtered scope | Top 50 and 100 counts are in the Rank filter facets and Overview |
| Toolbar | Table search, count, grouping, density, columns, export | Bulk bar replaces it on selection |
| Table | `DataTable` with the columns above | Default sort Volume descending |
| Footer | Count and freshness | Client mode up to 10,000 keywords |

As built (2026-10-06, [20-frontend-specification.md](../20-frontend-specification.md) section 5.3): the table has Keyword, Desktop and Mobile (superseded on 2026-11-04 by the one-device note below; then: one row for a keyword tracked on both devices, each column its rank with its change; the Device scope control shows one or both; headed "Change" no more: the change sits beside each rank), Ranking URL, Volume, KD, CPC, Intent, Priority, Group, Tags, Best rank (chooser only), Updated and Added. Volume moved to tier 2 so that Rank, Change and Ranking URL come first. The sparkline, SERP features, AI Overview and competitor columns, the metric strip and Check now are not built yet. The Rank filter is a single choice (Top 3, 4 to 10, 11 to 20, 21 to 50, 51 to 100, Beyond depth) without bucket counts, with Change (`chg`: Improved, Declined, Entered, Lost) and Stale beside it.

As built (rank features, 2026-10-29, [20-frontend-specification.md](../20-frontend-specification.md) section 5.3): the route is `/seo/keywords` with a redirect from `/seo/rankings`. Rank and Change are combined into one Rank column (current rank number and change slot to its right). Ranking URL is hidden by default and opens via the arrow link in the Keyword cell. Four columns are added: SERP features (`features`, priority 3), AI Overview (`aiOverview`, priority 2), Trend sparkline (`sparkline`, priority 2, 64 x 20 px in both densities), and Competitor rank (`competitor`, priority 4, default visible for first competitor). None of the four column types sorts. Filter chips add `featown` and `tmatch`. The summary strip (`MetricStrip` md) renders Tracked, Top 3, Top 10, and Top 20 counts via 5 single-row reads (Average rank, Visibility, and deltas wait for backend route `GET {P}/seo/rank-summary`). Check now (`useCheckNow`) runs from the bulk bar (up to 100 keywords) and the inspector header (`frequentAction`), followed by progress under the title. Inspector gains the Rank history card (90-day organic history with competitors, custom bands, and Table view alternative).

As built (one device at a time, 2026-11-04, plan `2026-11-04-keywords-one-device.md`): the Device scope control has two options, Desktop and Mobile (the URL key `dev` holds `mobile`; Desktop is the default and is kept out of the URL). The table has one Rank column (id `current_rank`, headed "Rank") and every figure beside it is that device's own: rank and change, ranking URL, SERP features, AI Overview, trend and Updated. A keyword not tracked on the device is not listed. The strip counts the tracked keywords of the device shown. The ranking pages popup lists the rank on the device shown. The export has one column "Rank (Desktop)" or "Rank (Mobile)". An action on a keyword still reaches both of its devices. This note supersedes the paired Desktop and Mobile columns and the Device scope that showed one or both in the first As built note above.

As built (adding in several countries, 2026-11-05, plan `2026-11-05-keywords-multi-country-add.md`, [08-seo-keyword-system.md](../08-seo-keyword-system.md) section 3.1.1): the Add keywords dialog has a required Countries multi-select, searched in the browser over the cached list of all countries and starting on the project's default country (a city default is replaced by its country, found by ISO code). At most 10 countries can be chosen in one add; the dialog says so and Add is refused over it. Without a default device from the project's settings the device is a required choice. Under the fields a plan panel reads, for example, "3 keywords × 1 device × 2 countries = 6 checks a day", then the estimated cost and the plan line ("used of limit, after this add"). The cost is "up to" and assumes depth 100, the standard queue and the asynchronous AI Overview; it is read from the price book and left out, with the checks and the plan line kept, where the price book cannot be read. The plan line reads `GET {W}/tracked-keyword-quota`; over the limit Add is refused with the shortfall named, and the API refuses it too with `quota_exceeded`. Each keyword is sent once per country in `bulk-create` requests of at most 1,000 items. An add that needs several requests is not atomic: when a later request fails, what the earlier ones added is kept and the result view says where it stopped. The result view names `keyword (Country)` for the keywords skipped or refused. The country control in the page toolbar lists "All countries" and only the countries the project has keywords in (`GET {P}/tracked-keywords/countries`), and it is a plain label for a project with no keywords. The Filter bar has a Country field with several values (`filter[country_id_in]`), which applies together with the control's country. A Country column follows Keyword when more than one country is in view. Bulk actions on "all matching" keep the country in view.

As built (column order and By group columns, 2026-11-05, plan `2026-11-05-keywords-by-group-view.md`): the columns follow this order: Keyword, Country (only while more than one country is in view), Rank, Ranking URL, Volume, KD, Intent, SERP features, AI Overview, CPC, the competitors, Trend, Priority, Group, Tags, Best rank, Updated and Added. CPC moved from after KD to after AI Overview; the Clicks and Impressions columns follow Volume (built 2026-11-05: Search Console counts of the last 28 days on the device shown, sortable, in the export as "Clicks (28 days)" and "Impressions (28 days)"; a cell reads the number, `0`, `Pending` while the first pull runs, or `Not connected`). The By group view lists one row per keyword group and leaves out the columns a group has no figure for: KD, Intent, SERP features, Trend, Tags, Group and the competitor columns. Their choice is kept for the All keywords view. A group row shows the keyword count, the keywords in the top 10 under Rank, the summed Volume, the mean CPC, the keywords cited in the AI Overview and the newest Updated time; the other cells, Country included, are empty. By group sets the table's `identityCap` (12-tables.md section 16): Keyword stops at its 480 px maximum while the other columns widen toward their own maximums, and only the room left once all are there goes to Keyword, so the six columns it leaves out do not make one very wide Keyword column. All keywords keeps the width resolution above.

As built (the By group view, 2026-11-05, plan `2026-11-05-keywords-by-group-view.md`; this replaces the "Group: none" toolbar menu of the Grouping paragraph above): a switch at the end of the table toolbar, before the density and column controls, chooses By group or All keywords (the URL key `view` holds `groups` or `flat`), and in By group a "Sort groups" menu orders the groups by most keywords, name, volume or best rank. The default is By group when the project has at least one group and the table is in client mode, otherwise All keywords; a `view` in the URL wins, and the table stays in its loading state until the default is known so a project with groups never shows the flat table first. A group row is one of the keyword's direct groups (one level, named by its path); a keyword in several groups is listed under each, and a keyword in none is under "Not grouped", last. A group with no keyword in view (device, country, filters or search) is not listed. Counts are of distinct keywords, never the API's `keyword_count`, and follow the device shown. The first group starts open; a group opens with its chevron, a click on its row, Enter or Right Arrow, and closes with Left Arrow. An open group shows its first 8 keyword rows (a keyword tracked in two countries has a row for each), then a row "Show N more" that shows the rest from any of its cells. A tick on a group row chooses the shown ids of all its keywords, those of a closed group and those behind "Show N more" included, so the bulk bar counts keywords ("13 selected"), not rows; a group with some of its keywords chosen is partly ticked; a keyword listed under two groups is chosen under both. An action on a group's keywords reaches both devices of each keyword. A search opens every group with a match (the first 8 limit still applies) and the groups open before it come back when it is cleared; J and K step over the keyword rows shown, so they do nothing while the open keyword's group is closed. The columns KD, Intent, SERP features, Trend, Tags, Group and the competitor columns are left out of By group, and a column choice made there leaves the choice for All keywords as it was. The row menu of a group has Open group, Check now, Add keywords, Rename group and Delete group. Open group, or `inspect=group:<id>`, opens the group drawer with its name, keyword count, the figures of the device shown (Top 3, Top 10, Top 20, volume, cited in the AI Overview, last checked) and its keywords with their rank, each opening in the keyword inspector; the drawer also opens in All keywords. By group works in client mode only (every row loaded, up to 10,000 keywords); above that the switch shows All keywords and By group is disabled with the reason, and a `view=groups` link falls back to the flat table.

Known limits of the By group view: the bulk bar takes the place of the view switch while a selection exists, so the view changes only after the selection is cleared (or by a link or Back); the selection is kept across the switch. "Export this group", nested group rows and dragging a keyword to another group are not built. A group row shows the sums of Clicks and Impressions over its keywords (every place), or `Pending` or `Not connected` when no keyword has counts.

### 9.4 Keyword Detail (T3)

Route `/seo/keywords/[tkId]`. Laid out on the T3 grid (section 5): the evidence column holds the rank history, URL, competitor, AI Overview history and GSC panels; the right rail stacks related prompts (the AI answers panel), SERP features and events. The content is unchanged from the single-column version; only the arrangement follows reference screen 3.

```text
| best crm for startups                                             [Link prompts] [...] [Check now]   |
| United States · Desktop · Google · depth 20 (deep check Mondays) · Updated 12m ago                   |
| Target /pricing · Group Product/CRM · Tags: comparison                                               |
| [Last 90 days v] [vs previous period v] [Competitors: 2 selected x] [+ Filter]                       |
+------------------------------------------------------------------------------------------------------+
| Rank           |Best rank       |Average rank    |Days in top 10  |Volume          |AI Overview      |
| 3 ↑5           |2               |4.6             |61              |12,400          |Cited #2         |
| Sep 29, 02:14  |Sep 12          |88 of 90 checks |of 90 checks    |Estimate, Aug   |18 of 28 checks  |
+----------------+----------------+----------------+----------------+----------------+-----------------+
| Overview    SERP snapshots    Diagnostics                                                            |
+======================================================================================================+
Evidence column (8 of 12)                                           Right rail (4 of 12)
+----------------------------------------------------------------+  +----------------------------------+
| Rank history, 90 days                             [Table] [...]|  | Related prompts (mention rate)   |
| [Organic] [Absolute] [Events] [Deep checks]                    |  | Prompt     ChatGPT Gemini AI Mode|
| Northwind 3 · HubSpot 1 · Pipedrive 5 · -- Previous period     |  | "best CR.." 8 of 12 3 of 4 2 of 4|
| 1  :~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~ |  | "which C.." 5 of 12 1 of 4    n/a|
| 10 :- - - - - - - - - - - - - - - - - - - - - - - - - - Top 10 |  | Suggested: "cheap CRM.."         |
| 20 :///////////////// Not in top 20 ////////////////////////// |  |                        [Activate]|
|    events:  URL changed Sep 12     AI Overview appeared Sep 10 |  +----------------------------------+
+----------------------------------------------------------------+  | SERP features, last 30 checks    |
| Target and ranking URL                                         |  | AI Overview ##.##..###.# 24 of 30|
| Target  /pricing                                               |  | PAA         ########..## 26 of 30|
| Ranking /blog/best-crm-startups  Mismatch                      |  | Video       ..#####.....  6 of 30|
| Sep 12  /pricing → /blog/best-crm-startups                     |  | Snippet     ............  0 of 30|
| Aug 30  /blog/crm-guide → /pricing                             |  | AIO owned (cited) in 18 of 30    |
| URL stability 0.93 (28 checks)                                 |  +----------------------------------+
+----------------------------------------------------------------+  | Events (latest 50)               |
| Competitor ranks (latest check)                     View all 20|  | Sep 29  Rank improved #8 → #3    |
| Domain            Now   30d ago   Role                         |  | Sep 12  Ranking URL changed      |
| hubspot.com         1         2   Competitor                   |  | Sep 10  AI Overview appeared     |
| g2.com              2         3   Third party                  |  | [Show older events]              |
| pipedrive.com       5         3   Competitor                   |  +----------------------------------+
+----------------------------------------------------------------+
| AI Overview history                                     View all|
| Date    Present  Own cited  Cited instead            Rank      |
| Sep 29  Yes      #2         g2.com, hubspot.com         3      |
| Sep 28  Yes      No         g2.com                      4      |
| Sep 27  No       n/a        n/a                         4      |
+----------------------------------------------------------------+
| Google Search Console (Google-reported)                        |
| Clicks 412 · Impr. 18,300 · Avg position 4.2                   |
| ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~ |
| Own chart and axis; never on the rank chart                    |
+----------------------------------------------------------------+
```

**Tabs, justified.**

| Tab | Why it is a tab |
|---|---|
| Overview | Default content: one scrolling page, everything above |
| SERP snapshots | Needs its own controls (snapshot date picker, compare with a second date, RBO distance) and a 1,000 px wide two-column compare |
| Diagnostics (Phase 15) | Answers a different question ("why am I losing this keyword") with evidence and hypotheses in fixed order ([20-frontend-specification.md](../20-frontend-specification.md) section 5.14) |

Competitor ranks, SERP features, AI Overview history, related prompts, GSC and events are sections, not tabs: each is short and users read them together.

| Region | Component | Notes |
|---|---|---|
| Header | `DetailPageHeader`; the 3 tabs sit below the strip (T3) | "Check now" primary (quota-aware); "Link prompts" secondary; More: Edit target URL, Tags, Archive, Copy link |
| Strip | `MetricStrip` `md` (76 px panel, 6 cells) | Volume carries `Estimate`; AI Overview item uses `AIOverviewStatus` text |
| Layout | T3 grid: evidence column `col-span-8`, rail `col-span-4`, 16 px gaps | Below 1280 px the rail panels follow the evidence panels in one column |
| Rank history | Evidence column. `ChartFrame` 240 px, inverted axis (1 at the top), depth band, guide lines at 3, 10, 20, event strip ([15-data-visualization.md](15-data-visualization.md) section 7) | Competitor overlays limited to 5 |
| Target and ranking URL | Evidence column. `SimpleTable` of URL changes | Cannibalization evidence when flagged, labeled as a hypothesis |
| Competitor ranks | Evidence column. `SimpleTable` (top 20 in "View all") | Role badges neutral |
| SERP features | Right rail. Feature heatmap (`Heatmap`, 1 row per feature, 1 cell per check) with presence counts | Owned cells in `primary` fill, present in `chart-reference`, absent empty |
| AI Overview history | Evidence column. `DataTable` capped at 10 | "View AIO" opens the AI Overview content in the inspector with the evidence viewer |
| Related prompts | Right rail (the AI answers panel). `SimpleTable` (32 px rows) with `k of n` per engine | "Activate" on suggested links (`prompts:write`) |
| GSC | Evidence column. `ChartFrame` 180 px, own axis, labeled "Google-reported" | Low-data rule applies |
| Events | Right rail, last panel. `EventTimeline` (latest 50) with the feed rows of [23-application-patterns.md](23-application-patterns.md) section 9.3 | "Show older events" loads 50 more ([18-notifications-alerts.md](18-notifications-alerts.md) section 7) |

### 9.5 Topics & Prompts (T2)

Route `/ai/prompts`. Tabs: Topics (the default), Prompts, Panels, Versions ([ADR-DS-022](adr/ADR-DS-022-topics-and-prompts.md)). Topics and Prompts share the filter bar, the saved view and the strip. The search field of each table finds rows; it is not a filter and does not change the strip.

**Topics tab.** One row per topic with prompts in scope. The chevron opens a topic in place: its prompts, most mentioned first, eight at most, then "Show all 17 prompts", which opens the topic inspector on its Prompts tab. The row opens the topic inspector; a prompt row opens the prompt inspector, and J and K then step inside that topic.

| # | Column | Type | Width | Priority | Notes |
|---|---|---|---|---|---|
| 0 | (select) | `select` | 40 | always | Topic rows only |
| 1 | Topic | text | flex, min 240 | 1 (pinned) | Chevron (24 px, `aria-expanded`), then the name in `type-body-strong` over "Category · 17 prompts" in `type-label`. Prompt rows are indented 44 px on `surface-subtle` and use `PromptCell` |
| 2 | Prompts | `count` | 96 | 2 | Prompts of the topic in scope |
| 3 | Mention rate | `rate` | 128 | 1 | Per engine prompt-weighted, then the equal-weight average; header note "avg of 4" (the number of engines in scope). With its change and sample |
| 4 | Citation rate | `rate` | 128 | 2 | Same rule, without the change |
| 5 | Top engine | engine | 160 | 2 | `EngineLogo`, name and rate of the engine with the highest mention rate; all engines in the tooltip |
| 6 | Trend | `sparkline` | 96 | 3 | Weekly mention rate: the mean of the prompts' trends |
| 7 | SEO visibility | value | 128 | 3 | Volume-weighted visibility of the topic's tracked keywords, with the keyword count below. Header note "volume-weighted" |
| 8 | Top 10 | value | 112 | 3 | Tracked keywords of the topic ranking in the top 10, "of 77 checked" below. Header note "keywords" |
| 9 | Updated | `date` | 144 | 4 | Latest observation in the topic |
| 10 | (actions) | `actions` | 40 | always | Open, Show in Prompts, Add prompt, Run now, Export |

The two search columns make this the one table that shows a topic on both channels. They describe the topic's tracked keywords, so the prompt filters do not change them (the tooltip says so), and they are empty on prompt rows. Every column except Topic and Mention rate can be switched off in the column chooser.

Toolbar: topic search, the count, "Expand all", Columns. Bulk bar: Run now, Export. Footer: "13 topics · 250 prompts · Updated ...". Below 768 px the rows become two-line list rows that open the topic inspector.

**Strip.** Prompts (with the number of topics below), then one card per engine: the metric of the engine columns as the value with its change, and the other headline rates on the line below ("Cited 21% · Share of voice 27%"). Counts are in the card's tooltip. With one engine in scope: prompts on that engine and its four rates, each with its counts. AI Overview counts "AI Overviews" and is not asked ([ADR-DS-022](adr/ADR-DS-022-topics-and-prompts.md), decisions 11 and 12).

**Topic inspector** (640 px by default). Header: topic name, category, prompt count and scope badges, "Add prompt". Tabs: Overview (Mention rate, Citation rate and Share of voice as three cards; "Visibility trend", the own brand against the three most mentioned competitors over eight weeks; "By engine", a bar and `k of n` per engine; "In search", the topic's keyword count, SEO visibility and Top 10 with a link to Rankings; "Top prompts in this topic", five rows with "View all"), Prompts (every prompt of the topic in scope), Competitors (mention rate per entity per engine), Related (the other topics of the category, related keywords). Content in [23-application-patterns.md](23-application-patterns.md) section 4.2.

**Prompts tab** (the Prompt Explorer, `/ai/prompts/explorer`). Shown with the prompt inspector open. Its default width is 640 px; at 1440 with the sidebar expanded it lays over the page and leaves 560 px of the table visible, per the overlay rules in [16-drawers-dialogs-popovers.md](16-drawers-dialogs-popovers.md) section 2.6. The drawing is schematic.

```text
| Prompts [View: Default v]   [Import] [...] [Add] | "What is the best CRM for a     [^][v][...][⤢][x] |
| Updated Sep 28, 02:10 · 250 core prompts         | 20-person startup?"                               |
| Explorer   Panels   Versions                     | CRM > Startups · Recommendation · Core · v3       |
| [28 days v][vs prev v][Engines 3][Panel: Core x] | Prompt · Updated Sep 28, 02:10        [Run now]   |
| [Branded: Excluded x] [+ Filter]                 |                                                   |
+--------------------------------------------------+---------------------------------------------------+
| Mention  Citation  Recommend.  SOV   Prompts     | Latest  History  Citations  Comp.  Stats          |
| 34%      21%       18%         27%   250         | ChatGPT      Gemini       AI Mode     Citation    |
+--------------------------------------------------+---------------------------------------------------+
| [Search /] 250  [Engine cols: Mention v] [Cols]  | 67%          75%          50%         38%         |
+--------------------------------------------------+---------------------------------------------------+
| Prompt          Topic   CGPT Gem  Mode Ment. Cit.| 8 of 12 obs  3 of 4 obs   2 of 4 obs  avg of 3    |
+--------------------------------------------------+---------------------------------------------------+
| best CRM for a. CRM     67%  75%  50%  64%   38% | ChatGPT · Sep 28, 01:14 · rep 3 · Valid           |
| which CRM is e. CRM     42%  3obs n/a  42%   25% | 1. {Northwind} is a solid pick for small          |
| CRM with best . Pricing 17%  25%  0%   14%   8%  | teams because it ... [1]                          |
| alternatives t. Compar. 58%  50%  75%  61%   44% | 2. {HubSpot} offers a free tier... [2]            |
| ...                                              | Mentioned Yes · Cited Yes · Rank 1 of 3           |
|                                                  | [Open evidence]                                   |
|                                                  | Gemini · Sep 27 · rep 1 · Valid ...               |
```

The drawing narrows the table to fit; at 1440 all columns below except Top competitor and Updated (priority 4) are visible.

**Columns.**

| # | Column | Type | Default / min width | Priority | Notes |
|---|---|---|---|---|---|
| 0 | (select) | `select` | 40 / 40 | always | |
| 1 | Prompt | `prompt` | 360 / 240, flex | 1 (pinned) | One line; `PromptTypeBadge` hidden in Compact density and while the cell is narrower than 384 px (a container query, so it also goes in a narrow column); lock icon for locked core panel |
| 2 | Topic | `badge` | 144 / 88 | 3 | Deepest term; path in tooltip |
| 3 | ChatGPT | `engineGroup` | 88 | 2 | Value of the engine-column metric (default Mention rate A1). 88 px, not 72: the header holds the engine name and its sort control |
| 4 | Gemini | `engineGroup` | 88 | 2 | Same |
| 5 | AI Mode | `engineGroup` | 88 | 2 | Same |
| 5a | AI Overview | `engineGroup` | 88 | 2 | Same, from the rank checks of the linked keyword. "No AIO" when the keyword showed none, "n/a" when no keyword is linked; the tooltip says which |
| 6 | Mention rate | `rate` | 112 / 72 | 1 | Equal-weight average of the engines in scope; header "Mention rate (avg of 4)" with tooltip naming the engines. When one engine is in scope this column shows that engine and the engine group collapses |
| 7 | Citation rate | `rate` | 112 / 72 | 2 | Same rule (A2) |
| 8 | Top competitor | `competitor` | 140 / 120 | 4 | Entity with the highest mention rate on this prompt, with its rate |
| 9 | Trend | `sparkline` | 96 / 88 | 3 | Weekly mention rate (equal-weight); gaps where insufficient |
| 10 | Updated | `date` | 144 / 104 | 4 | Last valid observation; stale badge |
| 11 | (actions) | `actions` | 40 / 40 | always | Run now, Edit, Open page |

Priorities follow [19-responsive-behavior.md](19-responsive-behavior.md) section 6.3: 1280 shows Prompt, the three engine columns, Mention rate and Citation rate; 1440 adds Topic and Trend; 1680 adds Top competitor and Updated. Default widths of all columns total 1,360 px, so all fit at 1680 (1,424 px table region). Opening the inspector never changes the set; the table scrolls horizontally with Prompt pinned. Column chooser extras: Recommendation rate, SOV, Change (per engine, colored only when detectable), Volatility, Linked keywords (count and primary keyword rank), Versions, Panel.

The toolbar "Engine columns" `MetricSwitcher` sets which metric the engine group shows (Mention, Citation, Recommendation, SOV) and writes `metric=`.

**Inspector** (640 px by default): header with prompt text in quotes, meta (topic path, type, panel, version); strip (sm) with one item per engine plus the equal-weight citation rate; tabs Latest, History, Citations, Competitors, Stats ([23-application-patterns.md](23-application-patterns.md) section 4.2). "Stats" shows per engine: estimate, `ConfidenceIndicator`, `SampleCount`, aggregation, and the link to the full statistics panel.

| Region | Component | Notes |
|---|---|---|
| Header | `PageHeader`, tabs Explorer, Panels, Versions | Primary "Add prompts" |
| Filter bar | Compare and Engine scopes; `Panel: Core` and `Branded: Excluded` default chips. The date range and location are in the top bar (location filters prompts by market, [13-filters-search.md](13-filters-search.md) section 4) | Device hidden on AI screens |
| Strip | `MetricStrip` `md` for the filtered scope: Mention, Citation, Recommendation, SOV (per selected engine; with several engines the strip shows per-engine mention items instead) | Never a silently pooled value |
| Table | `DataTable`. The header has two rows while several engines are in scope: a group cell that names the metric ("Mention rate by engine") over one sortable column per engine. With one engine the group is gone and Mention rate is that engine's | Default sort Mention rate descending. The change shows on Mention rate only |
| Inspector | Prompt inspector | `j`/`k` stepping |

As built (Topics tab views, 2026-11-13, plan `docs/superpowers/plans/2026-11-13-ai-wp-20-topics-by-engine.md`, code in `apps/web/src/features/prompts/topics-by-engine/`): the Topics tab has three views, chosen by an icon-only switch at the end of the table toolbar and kept in the URL key `view`: the List (the default, no key, the table described above and unchanged), `engines` (By engine) and `heatmap` (Heat map). Any other value reads as the List. `DEFAULT_TOPICS_VIEW` in `topics-view.tsx` is the one constant that flips the default. The engine metric is a Select (Mention, Citation, Share of voice) in By engine and the Heat map that writes `metric`, the key the Prompts tab already uses, so one choice serves the Prompts tab, both views and the drawer's engine panel. The List has no metric Select.

As built (By engine view, 2026-11-13, WP-20): the same `DataTable` with one rate column per engine shown (the chosen metric with its count beside it; under 4 answers the cell is the answers pill, for example "3 ans", and with none it is n/a), then Engine gap (id `engine_gap`, best engine minus weakest engine in points, one decimal, worked out from the exact values, sortable; its tooltip names both engines with their rates and counts and the engines left out for fewer than 4 answers). Mention rate (avg of N) stays in the table. Citation rate, Top engine and the average Trend start hidden in the column chooser in this view, because at 1280 px the second engine and the gap were past the edge of the table and at 1024 px the first engine was cut. The chooser also holds, per engine, the Mentioned and Cited counts, a Trend (`trend_<code>`) and a Leader (`leader_<code>`). The engine cell of a topic row is a button: one click opens the drawer on its Prompts tab with `?inspect=topic:<id>&itab=prompts&eng=<code>`, every other key kept, in one URL update (`use-drill.ts`). A topic opened onto its prompts (the chevron) shows each prompt with its value on every engine as plain text. The leader of an engine is the tracked competitor with the highest share of voice there (never the own brand; a tie goes to the higher mention rate, then to the order of the entities); the cell says "None named" when every competitor is at 0, and shows the answers pill with a "too few answers" tooltip under 4 answers that name a tracked brand. Leaders come from one read, `rows=topics&include=entities` (`topic-entities-query.ts`), made only while By engine is on and not on a phone. When it fails, a warning banner with Retry shows above the table and the other columns stay. A ghost button "Export by engine" (icon only on a phone) writes a CSV with one row per topic in the order of the API (parents, then their children with a "Parent topic" column): per engine the rate in percent to one decimal, the answers that count (empty for share of voice, which has none) and the valid answers, then Engine gap in points, Best engine and Engines with a rate, and a change column per engine only when a cell carries `previous`. An unknown figure is an empty cell, never 0. The search and the topic filter narrow the file as they narrow the table.

As built (Heat map and phone list, 2026-11-13, WP-20): the Heat map is `HeatmapGrid` in a `ChartFrame` (html mode, with its Table form and its CSV in the frame menu). Rows are the top level topics with their children in place, "No topic" last; columns are the engines shown, then "avg of N" (equal weight, the engines named in its tooltip) from 2 engines. A cell is the percent, a hatched "n ans" under 4 answers, or "n/a" with none, and it is a link to the drawer on Prompts for that engine with the filters kept; the topic name opens the Overview. An "Order rows by" Select writes `sort`: Prompts (the default, no key), Average rate (`avg_rate`) and Engine gap (`-engine_gap`). The Heat map ignores the search field and says so under the toolbar ("Search does not narrow the heat map"); its footnote says that topic rows overlap, so a prompt in two topics counts in both. Under 768 px the List and By engine are one list of two-line `DataTableList` rows, the topics with the highest average mention rate first: line 1 the topic (a child by its path) and its average mention rate, line 2 "Best on {engine} {rate}, N engines" or "No engine has a rate yet". A row opens the drawer on Overview. The switch offers only List and Heat map there, and the Heat map stays a grid that scrolls.

As built (pooled weekly points, 2026-11-13, WP-20, [c2-summary.md](../ai-visibility/contracts/c2-summary.md) C-10, C-11 and C-18): every trend this package draws reads `is_pooled`, `pool.weeks` and `prompts` and says the pooling in words, because a canvas line cannot restyle one point. A point that shows several weeks has the tooltip title "N weeks to {date}", the same row name in the Table form, and the C-18 sentence in the chart footnote; the sentence appears only when at least one point of the chart is pooled. A per engine sparkline tooltip says how many of its points are pooled. A point under 4 answers is hollow with no band. The prompt History tab follows the same pool: its keys `chartFootnote`, `chartSummary` and `weekColumn` change with the pool length (commit da60e73e, after F-14, commit e5ea65d0).

As built (topic drawer, 2026-11-13, WP-20, code in `apps/web/src/features/prompts/topic-drawer/`): the header shows the category (the path above the topic, none for a top level topic), the prompt count and the scope of the counts ("3 engines, Germany, Non-branded") as badges; Add prompt (opens the add dialog with the topic chosen; absent without `prompts:write` and for "No topic") and Run now (the screen's run, which asks first above one prompt; absent without `runs:trigger`, disabled with its reason); and "N of M" with Previous, Next, J and K, all from the shared stepping hook over the order the Topics tab last drew (`topic-order-store.ts`). A topic that is not in that order gets none of the stepping. Below 640 px the Add prompt and Run now labels are icon only. The tabs are Overview, Prompts, Competitors and Related. Overview, in order: the three rate cards, By engine, Trend by engine, own brand against the top 3 competitors, In search, top prompts. By engine is a `TopicEnginePanel` row per engine (logo, bar, percent, "k of n answers, p prompts", the change when the cell carries `previous`, "No answers" with none) with its own metric Select, then one comparison sentence: best and weakest engine, the gap in points and the interim unpaired Newcombe test on the pooled answers ("within normal variation" or "larger than normal variation", labelled as such), never for share of voice and not when an engine has fewer than 4 answers. Trend by engine draws one line per engine with the 95% Wilson band of the pooled answers, with a Table form. The competitor chart defaults to the average of the engines ("avg of N engines") and can switch to one engine; the 3 competitors are the most mentioned in the window and keep their stored colour. In search reads the tracked keywords twice with `limit=1` (`filter[term]=<id>` and the same with `filter[rank_lte]=10`) and shows "Keywords: N tracked and given this topic" and "Top 10: M of N tracked" with a link to Rankings. A total of 0 says that no tracked keyword is given this topic, never a rank fact. The weekly read of the drawer is `rows=topics&include=series,entities&filter[term]=<id>` (`topic-trend-query.ts`); "No topic" has no `filter[term]`, so its trend reads the page row and its competitor chart says "Read per topic". Prompts shows the prompts of the topic and of the topics below it; with `eng` it keeps those with an answer on that engine, ordered by the chosen metric on it, with a removable chip and a count of the prompts it hides. Competitors is a table of the tracked entities (own brand first, at most 20) by engine, Share of voice or Mentioned, with the leader of each engine in heavier type and named for screen readers; WP-23 decorates it. Related lists the sibling topics (at most 10, most prompts first) with prompt count and mention rate, each opening that topic's drawer. From a topic to the prompts behind one engine takes two clicks: the topic name, then an engine row of the panel; from the By engine view or the Heat map it takes one. `eng` is dropped when the drawer closes, changes tab or opens another record (the opt-in `entryKeys` of `useInspector`); J and K keep it.

As built (owner defaults, 2026-11-13, WP-20; assumed so work could go on, for the owner to confirm): (1) the List stays the default view and By engine is one click away; (2) the leader of an engine is the tracked competitor with the highest share of voice, a tie to the higher mention rate, then to the entity order, and "None named" and "Too few" are words, not blanks; (3) the engine gap is unsigned, to one decimal, from exact values; (4) the engine comparison is the interim unpaired Newcombe test on pooled answers, because the API's paired test does not exist yet, and has none for share of voice; (5) pooled points are marked by words, not by restyling a point; (6) Add prompt and Run now are both in the header, with Run now moving to More only if they did not fit at 390 px (it did not move: the two labels go icon only below 640 px instead); (7) In search counts come from tracked keywords with `filter[term]`, and SEO visibility (WB-TI-14) and related keywords (WB-TI-20) are not built; (8) the Heat map ignores the search field and says so; (9) List and By engine are one list on a phone and the Heat map keeps its grid; (10) stale means no valid answer for 7 days (`STALE_AFTER_DAYS` in `history-model.ts`, an interim rule until WP-18's CF-27).

As built (known limits, 2026-11-13, WP-20): the Heat map ignores the search field. J and K inside a prompt opened from the engine filtered list step the unfiltered order of the topic's prompts. The change in the engine panel needs `compare` in the page read, which WP-19 passes; until then a cell shows a change only when it carries `previous`. At 1024 px the By engine table scrolls a little to the right. The bars of the engine panel use the neutral chart token, which has low non-text contrast; the text beside each bar carries the value. WB-TI-14 and WB-TI-20 were skipped on purpose (see default 7). In search relies on the keyword topic and the prompt topic being one vocabulary (BE-TOPICS-07, fact F14 of the plan), which is not verified; `page.total` may count a keyword tracked on two devices twice, also not verified. The List view Trend column (WP-18's) still ignores `is_pooled` and does not carry the C-18 sentence. The stale state (default 10) exists on the engine panel and the two trend charts of the drawer only, not on By engine, the Heat map, the phone list, Competitors, Related or In search. On a phone the By engine view is a list without selection, expansion or a row menu (WB-TPE-17), and the "avg of N" of its line 1 is read by screen readers only, because the shared `DataTableList` renders it screen reader only; line 2 shows the engine count. Heat map cells show the percent, and the count only in the tooltip and the Table form (the shared `HeatmapGrid` design). For a topic the Wilson band and the interval in the Heat map tooltip are of the pooled successes over the trials, while the plotted value is the prompt weighted mean, so a point can sit off centre or outside its band (the note "Each prompt counts once" covers it in part). Heat map links push a history entry and do not set the entry that `useInspector` goes back to, so Close replaces the entry (one extra Back press).

As built (edits outside the package, 2026-11-13, WP-20): `components/app/inspector/use-inspector.ts` gains the opt-in `entryKeys` option (default none) and a counter of mounted instances for `pushedFrom`; 37 other test files that use the hook pass unchanged. `components/app/chart/bar-list.tsx` gains the optional row props `replace` and `onSelect`. `components/app/chart/topic-engine-panel.tsx` is new, with one specimen group in the gallery (`chart-parts-section.tsx`). `components/app/data-table/data-table.test.tsx` has a hardened context menu test (it now waits for focus and for the close; the cause was inferred from the failing line and never reproduced on the old test; 20 of 20 full runs of the file pass under CPU load). `components/design-system/registry.test.tsx` has the section timeout raised from 30 s to 90 s, because a section took 37 s on a loaded machine. `topics-table.tsx` and `prompts-screen.tsx` take small hunks for the views, the drawer extras and the topic order.

As built (browser pass and tests, 2026-11-13, WP-20): headless Playwright against the mocked build took 96 screenshots a run (390, 768, 1024 and 1280 px, light and dark, Default and Compact density). It found 3 layout defects, all fixed: the drawer header at 390 px, the Competitors table width, and the By engine columns at 1024 and 1280 px. It also found one functional bug that the jsdom tests could not see: the engine row link of the panel replaced the URL but the drawer stayed on Overview when a click had opened it. It is fixed with an `onSelect` on the row that goes through `useDrill`. The e2e spec `apps/web/e2e/flows/ai-topics-by-engine.spec.ts` (12 named tests and a 16 test matrix of 4 widths, 2 themes and 2 densities) passed 75 of 75 together with `ai-prompts` and `ai-chart-grids`. Not verified: the drawer header at exactly 440 px, and a manual look in a real browser.

As built (compare, 2026-11-14, WP-19, plan `docs/superpowers/plans/2026-11-13-ai-wp-19-compare-deltas.md`, code in `apps/web/src/features/prompts/compare/` and `apps/web/src/lib/compare/`): compare is scope and lives in the URL key `cmp`. No key means on (D-03), `cmp=off` means off, any other value reads as on and is never written, and Clear filters leaves it. The "Compare with" Select in the toolbar (192 px) offers "vs previous period" and "No comparison" only. Same period last year and a custom window exist in the API and are not offered, because the data does not reach back far enough. The page makes one summary read, with `compare=previous_period` only while compare is on; there is no two read fallback, because the lane is merged. The compared window comes from `compare_window` in the response, never from a client guess. It reaches tooltips through `ComparedWindowProvider` and, for the Prompts tab columns (built above the provider), through an optional window the screen passes in. A change is drawn only while the address says on and the cell carries `previous`: turning comparison off hides every change at once, although the held read still carries them. One shared pure helper, `lib/compare` (`parseCompare`, `cmpParam`, `compareParams`, `isCompared`, `comparedWindow`, and the change model `rateChange`, `engineChangeOf`, `averageChangeOf`, `stripChangeOf`, `deltaInput`, `RateChangeInput`), serves more than this page. The Overview (the WP-33 scope and the cards built on it) already imports it; WP-21 keeps its own `cmpOf` until its next rebase.

As built (when a change is coloured, 2026-11-14, WP-19, [17-statistical-methodology.md](../17-statistical-methodology.md) section 6): the backend sends no detectable flag (BE-STATS-02 is WP-58), so the web decides with the interim unpaired Newcombe test on counts (`lib/stats/change.ts`). Every change is drawn as `Delta test="interim"`. It is coloured (positive-text or negative-text, by polarity) only when that test says detectable, and no source file of the package names a tone class. A change that was tested and is not larger than normal variation is neutral and reads "within normal variation". A change with no test is neutral and says why in words: share of voice (it has no count of successes), and a pair whose weighted rates and pooled answers move in opposite directions. A period with under 4 valid answers, or no previous period, gives no change at all: nothing is drawn beside a percent or in a chip, and a change column reads n/a with the reason in its tooltip. A change under 0.05 points reads as no change, never "down 0 pts". Changes are in points, never a relative percent, and the tooltip gives the previous value with its answers and the compared window. The Mention rate and the drawer cards are equal weight averages of engines. Their change takes only the engines that have a rate in both periods, equal weight on both sides, and the test runs on the answers of those engines pooled; the tooltip says so ("Average of 2 engines that have a rate in both periods, tested on pooled answers"). When one engine among several took part, the tooltip names it ("Change of ChatGPT only"). A strip chip is the prompt weighted rate over each period's own prompts (a prompt present in one period only counts in that one), with the counts in the tooltip. WP-58 and WP-59 later swap one function (`rateChange`) for the server verdict, and `test` becomes `paired`.

As built (change on Topics and Prompts, 2026-11-14, WP-19): each engine chip of the strip shows its Mention change in points, and its tooltip adds the previous figure with its answers and prompts. The Mention rate column, on Topics and on Prompts, shows the change of the average beside "avg of N" (for example "100% avg of 2 +13.4 pts"). The Prompts tab has one more column per engine shown, hidden until the column chooser asks for it: "ChatGPT change", ids `change_<code>`, each a `col.volumeTrend` of the metric the page shows (Mention, Citation or Share of voice, which is never coloured). It sorts by points with n/a last in both directions. Its tip is the table's own `cellTip`, so the cell has no tab stop. The column seam context `PromptColumnContext` gained `compare`, `comparedWindow` and `changeWords`, because a column is built without a hook. Change cells are left aligned: `DeltaCell` pushes its value to the right edge and the column API has no header alignment, so the cell draws `DeltaValue`. The Citations tables draw `DeltaCell` in their columns and meet the same mismatch.

As built (Detectable changes only, 2026-11-14, WP-19): the chip is the enum field `detectable` with the one value `only` (URL `detectable=only`), in the + Filter menu, reading "Show: Detectable changes only". On the Topics tab it keeps the topic rows whose Mention change, of the average of the engines, is detectable; the prompts of a kept topic stay whole, and so does the footer's prompt count. On the Prompts tab it keeps the prompt rows whose change is detectable. The strip follows the kept prompt rows on both tabs. While the held read has not been compared yet, and after a failed read, the chip leaves the rows alone, so a toggle never empties the table for a moment. When no row is left, the state is never blank: with comparison off it says that no change can be detected, with the action Compare with previous period and Clear filters beside it; with comparison on it says how many rows were compared and that none changed by more than normal variation, or that the previous period has no answers (`previous_answers` 0), or that no row has enough answers in both periods; a search that finds nothing keeps the generic filtered state.

As built (topic drawer change, 2026-11-14, WP-19): the three cards (Mentioned, Cited, Share of voice) show the change of the average over the engines beside "avg of N"; Share of voice is neutral and its tooltip says that no test exists for it. Top prompts and the Prompts tab show each prompt's Mention change (the average over the engines shown) at the end of the meta line, through an optional `change` slot of `PromptRow`; "Show all N" still opens the Prompts tab. The engine filtered list shows the change of the chosen metric on the chosen engine. The By engine rows of the drawer and the By engine export (WP-20) get their changes from the page's read. The drawer rows show none at once when comparison is off (`engine-panel.tsx` takes the same guard as the cards, because the held rows carry cells). A topic with no previous period shows no change, and its tooltip says "No answers in the previous period" once the response has been compared. The cards and the prompt meta lines carry `TippedChange`: a tab stop only where a tip exists, never in a table cell.

As built (layout and accessibility of the change, 2026-11-14, WP-19): the Mention column is 152 px wide in the fixed table, whatever width it asks for (a request for 200 px is not honoured). The widest case, "100% avg of 2 +13.4 pts", fits with `gap-1` and no wrapping, with about 1 px to spare. The spoken text of a `Delta` is positioned absolutely, so `ChangeInline` wraps it in a `relative inline-flex` box; without that box the strip row widened the page to 405 px at 390 px. With `cmp=off` no tab stop is added anywhere.

As built (limits and compromises of compare, 2026-11-14, WP-19):

- The Detectable changes only chip has no tooltip: `FilterField` and `FilterOption` have no tooltip support (shared filter files, a follow-up for the coordinator). The "interim test" tooltip of WB-TPF-07 is open; the message `prompts.compare.detectable.tip` is in the catalog and not used.
- After toggling compare, a failed read shows the existing banner with Try again and the Prompts rows stay. The held rows do not stay, because a changed query key drops the placeholder data.
- The sort value of the change columns follows the compare switch: with comparison off every change cell is n/a and sorts last.
- The phone Topics list (390 px) shows no change per row.
- Shared findings, not fixed here: in the shared toolbar the chip truncates ("Show: Det...") and the toolbar wraps to three rows on the Eventus Prompts tab at 1280 px; the `DataTable` empty state is centred on the full table width, which is off screen at 390 px on the Prompts table; the last chip of `MetricStrip` has a focus ring that scrolls 4 px; at 1280 px the inspector overlays instead of docking; the By engine row change has no tooltip of its own (the row's tip shows).
- Tooltips say "interim test" and "pooled answers", which is jargon for an end user; the wording is for the owner to confirm.
- Tests: `topic-drawer-wiring` "keeps the drawer content while the summary is read again" fails about 1 run in 3 of the full suite on plain develop, so it is not from this package. In `ai-topics-by-engine.spec.ts` one assertion counts visible text only, because a card change holds its tooltip text in a hidden description.

### 9.6 Prompt Detail (T3)

Route `/ai/prompts/[promptId]`.

```text
| "What is the best CRM for a 20-person startup?"                [Edit] [Statistics] [...] [Run now]   |
| v3 · Core since Jun 1, 2026 · CRM > Startups · Commercial · Recommendation · Not branded             |
| Overview   Answers   Citations   Competitors   Fan-out   History                                     |
| [vs previous period v] [Engines: 3 v]                                                                |
+------------------------------------------------------------------------------------------------------+
| ChatGPT mention|Gemini mention  |AI Mode mention |Citation (avg 3)|Recommend. CGPT |Structured top 3 |
| 67%            |75%             |50%             |38%             |50%             |4 of 9 lists     |
| 8 of 12 obs    |3 of 4 obs      |2 of 4 obs      |equal-weight    |6 of 12 obs     |ChatGPT          |
+----------------+----------------+----------------+----------------+----------------+-----------------+
| Engine     Mention        Citation     Recommend.     Top-3 list   Outcome mix (A4)                  |
| ChatGPT    8 of 12  67%   5 of 12      6 of 12        4 of 9       [####====..::]  4 outcomes        |
|            52% to 79%     29% to 56%   classified 11 of 12                                           |
| Gemini     3 of 4   75%   1 of 4       Insufficient   n/a          [##==..]                          |
| AI Mode    2 of 4   50%   2 of 4       n/a            n/a          [##..::]                          |
+------------------------------------------------------------------------------------------------------+
| ChatGPT mention, 12 weeks       | Gemini mention, 12 weeks        | AI Mode mention, 12 weeks        |
| ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~  | ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~  | ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~   |
| CI band · v3 boundary Sep 14    | hollow points: insufficient     | model change Sep 2               |
+---------------------------------+---------------------------------+----------------------------------+
| Recommendation and sentiment (when mentioned)    | Related keywords                                  |
| Recommended given mentioned  6 of 8 (A6)         | Keyword              Rank  AIO        Vol         |
| Sentiment: positive 5 · neutral 2 · negative 0 · | best crm for startups   3  Cited #2  12,400       |
| mixed 1 (A13, four shares, no score)             | crm for small teams     9  Not cited  4,400       |
```

**Tabs** (6, the maximum):

| Tab | Content | Why a tab |
|---|---|---|
| Overview | Strip, per-engine rate table with intervals and outcome mix, per-engine trend small multiples (140 px each) with CI bands and boundaries, recommendation and sentiment, related keywords | Default |
| Answers | Observations table (engine, date, replicate, status, facts) with the evidence viewer in a split layout; compare two (`AnswerCompare`) | Own controls: selection, compare, view mode |
| Citations | Top domains and pages per engine with new and lost markers and `min_support` | Own `min_support` control and engine split |
| Competitors | Mention, recommendation and SOV per entity per engine; A14 gap with paired interval | Entity comparison table with metric switcher |
| Fan-out | Queries by frequency, matched keywords with rank, "Add to keyword inbox" (engines with fan-out only; tab hidden otherwise) | Different question and data source |
| History | Version diffs, panel membership, model and extractor changes (`EventTimeline`); volatility metrics (flip rate, citation Jaccard, within-run disagreement), descriptive only | Audit trail read rarely |

Layout on the T3 grid (section 5), Overview tab: the rate table and the per-engine small multiples take the evidence column; recommendation and sentiment and related keywords stack in the right rail. Other tabs use the full width.

[20-frontend-specification.md](../20-frontend-specification.md) section 5.6 lists eight tabs; Recommendation moves into Overview and Volatility into History to respect the 6-tab limit ([11-navigation.md](11-navigation.md) section 6).

| Region | Component | Notes |
|---|---|---|
| Header | `DetailPageHeader` | Primary "Run now" (`runs:trigger`); "Edit" opens the prompt editor dialog with lint and the version warning; "Statistics" opens `StatisticsPanel` |
| Strip | `MetricStrip` `md` | Small samples show counts first ("8 of 12 obs") |
| Rate table | `SimpleTable` with `ConfidenceIndicator` text under each rate | 100% stacked outcome bar per engine, never collapsed |
| Trends | Small multiples, shared axes, `echarts.connect` crosshair | Version and model boundaries drawn |

As built (Citations tab, 2026-11-13, WP-21): the Citations tab sits in the prompt inspector (the overlay aside, a sheet below 900 px), not on a detail page route. It is the third of the five tabs the inspector lists today: Latest, History, Citations, Competitors and Stats (Fan-out joins with WP-24). The seam `features/prompts/seams/inspector-tabs.ts` took two lines, the import and the `citationsTab` entry, placed after History; `prompt-inspector.tsx` is untouched. At 390 px the row shows Latest, History, Citations and Competitors and puts Stats under More tabs (measured in the e2e run). Code: `apps/web/src/features/prompts/inspector/citations/`. The reads, types and share model are in `apps/web/src/lib/citations/`, which the Citations page imports too, because a feature may not import another feature.

As built (what the tab says, 2026-11-13, WP-21), top to bottom:

1. A banner at the top of the tab, not in the inspector header: the header has no slot, and `prompt-inspector.tsx` belongs to WP-16 (moving the banner is one hunk, for later). Info tone: "Cited in 3 of 8 answers; last answer {time}; 4 own pages cited". Neutral tone: "Cited in 0 of 8 answers; last answer {time}". With no answer in the window it is a plain line, not a banner. Cited means the own domain is cited: the answers counted are the own role's `by_role.observations` of `meta.answers`, and own pages cited is `page.total` of a pages read narrowed to the own role.
2. An engine control (All engines, then the enabled engines in the fixed engine order) and "Fewest units per row" with 1, 2 or 3, default 1, because one prompt has about 8 answers.
3. Scope lines: the shares are of N citation units in M answers; which engine is read when one is chosen; the stale note when no valid answer came for 7 days; and "The previous period has no answers, so nothing is marked New or Lost" when that holds.
4. Top domains and Top pages, five rows each. A share is followed by "of N units": visible in Top pages from the `md` breakpoint up and read by screen readers in the compact Top domains table, with the total in the scope line above. A row is marked New only when `previous` is 0 and `previous_answers` is above 0. Below Top domains, "Lost since the previous period" lists up to five domains with the units they had before. With All engines and more than one engine enabled, Top domains adds one count column per engine, and an engine with no valid answer in the window reads n/a, never 0; a chosen engine goes to `filter[engine_code_in]`. When no answer cites the own domain, the lead says "Your domain is not cited in any of the N answers read. These sources are cited instead." When the pages read finds no own page, Top pages says so in words.
5. "Cited in each answer": the latest 10 valid answers, each with the own page cited and its place ("Source 2 of 9", the order the engine listed its sources, never a rank) and "and N more own pages"; or Not cited (the answer cites sources and none is own); or "No source in this answer" (not the same fact). The Others count opens a popover of up to five domains with their page counts, titled "Cited instead" when no own page is cited and "Also cited" otherwise. The date opens the answer in the viewer.

As built (reads of the tab, 2026-11-13, WP-21): the reads run only while the tab is shown (the inspector unmounts hidden panels) and for a prompt that exists, and each loads, fails and retries alone. Top domains and Top pages: `sources/domains` and `sources/pages` with `filter[prompt_id]`, `limit=5`, `compare=previous_period` and `min_support`. Own pages: `sources/pages` with `filter[domain_role_in]=own` and `limit=1`. Lost: `sources/changes` with `kind=lost`. Answers: `observationsQuery` (the same cache entry as History) joined by observation id to the first 200 rows of `ai/citations` for the prompt; an answer older than those rows reads n/a with the reason, and the tab says "Based on the latest N answers". A branded prompt is read with `include_branded=true`.

As built (marks and layers, 2026-11-13, WP-21): in this tab the own domain is marked by its Own badge and primary text, from a local identity cell (the domain on its own line, the badges under it, so a competitor badge does not leave the domain one character in the 322 px of table in the phone sheet); third party rows carry no badge. Engine column headers are text (see the limits under 9.7). The `CountPopover` and the dropdown layers now sit on the shared z tokens (F-19, commit dd3740da), and the popover opens inside the viewport at 390 px (measured x 32 to 382).

As built (change in the strip, 2026-11-14, WP-19): the strip above the prompt inspector's tabs shows each engine's Mention change in points beside its rate. The item holds the tooltip, so it is a tab stop: the tip gives the previous value with its answers, the compared window and the verdict ("within normal variation" or "detectable", then "interim test"). No change is drawn while the counts are read again, and none with `cmp=off`. The Citation average has no change (the brief asks for a change per engine). `prompt-inspector.tsx` is untouched; the hunk is in `inspector-strip.tsx`. At 390 px the sheet's strip lets "100% +14.3 pts" cross the divider between two items, because the shared `MetricStrip` delta does not wrap (a shared fix: let the value line of the `sm` strip wrap).

### 9.7 Citation Intelligence (T2)

Route `/ai/citations` with tabs Domains, Pages, New and lost.

```text
| Citations  [View: Default v]                                                    [Export] [...]       |
| Updated Sep 28, 02:10 · 18,420 citation units in 4,812 observations                                  |
| Domains   Pages   New and lost                                                                       |
| [Engines: 3 v] [Role: Third party x] [Topic: CRM x] [+ Filter]                                       |
+------------------------------------------------------------------------------------------------------+
| Citation units |Distinct domains|Effective srcs  |Own cit. share  |New sources     |Lost sources     |
| 18,420         |1,204           |86.3            |9.1% +0.8 pts   |37              |12               |
| 4,812 obs      |registrable     |inverse HHI (C3)|1,676 units     |min support 2   |after 2 windows  |
+----------------+----------------+----------------+----------------+----------------+-----------------+
| [Search domains /]  1,204 domains       [min support: 2 v] [Density v] [Columns] [Export]            |
+------------------------------------------------------------------------------------------------------+
| Domain             Role        Category    Units  Share   Δ share   CGPT  Gem Mode  Cited with Trend |
+------------------------------------------------------------------------------------------------------+
| > g2.com           Third party Review site 1,912  10.4%  +1.1 pts    12%   9%  10%  HubSpot    /\_/  |
| > northwind.com    Own         Vendor site 1,676   9.1%  +0.8 pts    11%   6%  12%  Northwind  _/-   |
|     /pricing                                 612   3.3%               4%   2%   5%                   |
|     /blog/best-crm                           388   2.1%               3%   1%   2%                   |
| > hubspot.com      Competitor  Vendor site 1,402   7.6%  −0.4 pts     9%   7%   6%  HubSpot    -\_   |
| > capterra.com     Third party Review site   988   5.4%  +0.2 pts     6%   5%   5%  Pipedrive  ___   |
|   ...                                                                                                |
```

**Domain columns.** Domain (`domain`, 220, pinned, favicon per `DomainCell`), Role (`badge`: Own, Competitor, Third party, neutral), Category (`badge`), Citation units (`count`, C2), Source share (`rate`, C1), Δ share (`rateDelta`), Observations and Prompts (`count`, chooser), ChatGPT, Gemini, AI Mode share (`engineGroup`), Cited with (`competitor`: entity most often mentioned in answers citing the domain; this is the competitor overlap signal at row level), New or Lost (`badge`, outline, when applicable), Trend (`sparkline`).

**Drill-down.** Domain rows expand to their cited pages (one level, [12-tables.md](12-tables.md) section 16), top 10 pages with "View all 48 pages" opening the Pages tab filtered to the domain (`domain=`). Clicking a domain row opens the domain inspector; clicking a page row opens the source (cited URL) inspector.

**Owned vs third-party.** `Role` scope chip (Own, Competitor, Third party) with counts; the strip's "Own citation share" is always shown regardless of the role filter, because it answers the main question of the screen.

**Competitor overlap.** At row level through "Cited with"; at domain level in the inspector (entities co-mentioned when cited); at entity level through C7 on the Competitors screen.

**Engine breakdown.** Engine group columns follow the Engine scope; with one engine selected, the group collapses and Share is that engine's value.

| Tab | Content |
|---|---|
| Domains | As drawn |
| Pages | URL grain: page (`url` with host), escaped title, domain role, units, share, engines, first seen, last seen; "Retrieved, not cited (ChatGPT)" as a scope chip (C8) with own pages marked |
| New and lost | C5 and C6 lists with `min_support` control and the rule in `MetricInfo` ("Lost after 0 units in 2 following windows") |

Categories and publisher opportunities live under AI Visibility > Sources ([11-navigation.md](11-navigation.md) section 1).

As built (page, 2026-11-13, WP-21): the page is `/{workspace}/{project}/ai/citations` (`data:read`, live in the sidebar), code in `apps/web/src/features/citations/`. The header has the title, the meta line, the saved view menu, Export CSV and a More actions menu (Copy link). The date range is the top bar's project-wide scope and is not a filter chip. The meta line says "Updated {time}; N citation units in M answers", where the time is the newest citation in scope (one `ai/citations` read with `limit=1`); it says "No new citation since {date}" from 7 days on and "No citation in this window" with no units. There are two tabs, Domains and Pages, in a typed list (`CITATION_TABS`, built by `defineCitationTabs` in `citation-tabs.ts`, which throws on a repeated id), so WP-22 adds New and lost with one entry. The tab is the `tab` key and changes with a history push; every other change replaces the entry. There is no new single-key shortcut (decision D12): `f` stays the filter bar's. No row opens an inspector, because those are WP-22's; a click on a domain row opens or closes it. Files shared with WP-22 are in `apps/web/src/lib/citations/`: `types`, `source-queries`, `share-model`, `entities-query`, `group-answers`, `prompt-texts-query` and the `methodology` constant.

As built (strip and its reads, 2026-11-13, WP-21): six items, in this order, each from its own read, each failing alone (n/a with the reason in its tip, and one warning banner "Some figures could not be loaded." with Retry). If the scope read itself fails, the strip and both panels give way to an inline error with Retry and the header stays.

- Citation units, with "N answers, all engines" (the engines are named when some are chosen): the scope read, `sources/domains` with `limit=1`, `min_support=1`, `include=by_role_by_engine,series` and `compare=previous_period`, for `meta` only. It does not depend on the tab, the minimum or the role.
- Distinct domains: `sources/diversity`, `meta.distinct_domains` (not `page.total`).
- Effective sources: `sources/diversity`, `meta.effective_sources_engine_average`, the average over the engines that have units, with equal weight, never pooled. The tip lists each engine with its units, and a MetricInfo gives the definition.
- Own citation share: from the scope `meta`, the own role's units over every unit in scope, with "N of M units". The Role filter never narrows it or any other strip item.
- New sources and Lost sources: `sources/changes` with `kind=new` or `kind=lost`, `limit=1` and the page's `min_support`; the count is `page.total`.

The change of the own share comes from a second read of the same route over `meta.compare_window` (`limit=1`, no compare), asked only with the comparison on and `previous_answers` above 0, because `meta` has no previous total. It is in points, neutral and never coloured, since no detectability test exists for a source share. A row's change in a table is its share now minus its `previous` units over that same previous total. A New row needs `previous` 0, `previous_answers` above 0 and units at least the minimum; with `previous_answers` 0 nothing is marked and the New and Lost counts are n/a with a reason ("The previous period has no answers, so nothing is new"), never 0. "No comparison" (`cmp=off`) stops the previous read and every change; the New and Lost counts are server counts and stay.

As built (Domains tab, 2026-11-13, WP-21): `DataTable` in tree mode. One server read, `sources/domains` with `limit=200`, `include=series,cited_with,by_role_by_engine`, the sort (Citation units, Answers or Prompts, one select, because the tree has no sort of its own), `min_support` (1, 2, 3, 5 or 10, default 2; rows below it are left out and shares and totals do not change) and `compare`. Columns: Domain, Role, Category, Units, Share, Change, one share column per engine in scope, Answers, Prompts, Cited with, Status, Trend. A share shows "of N units" in its tooltip and the units behind it are in the scope line above the table. With one engine in scope the engine group is gone and Share is that engine's value. An engine cell is n/a, with a reason, when that engine has no unit in scope, never 0%. The engine totals are the roles of `by_role_by_engine` added up. Answers and Prompts are in the column chooser, hidden. Category is in the chooser, hidden, and every cell is n/a ("Categories arrive with the Sources work", WP-60). Cited with names the entity most often named in the answers that cite the domain, or says "None named". Trend is the weekly share against the scope's weeks, with a gap for a week with no unit in scope and a text alternative. New is an outline badge in Status.

A domain row opens onto its top 10 pages, one `sources/pages` read for each open row (its registrable domain and its role), only while it is open; "View all N pages" appears when there are more, and links to `?tab=pages&domain=equals:<registrable>` with every other key kept except `cols`, since the two tables have different columns. The own row is marked by its Own badge in the Role column and the `rowTone` tint, not by `DomainCell`'s `role` prop: that prop draws a badge of its own beside the name, which would repeat the Role column, and `DomainCell` has no option for primary text alone (a later shared change). The domain row shows the Role badge only. Above 200 matching domains the table lists the 200 most cited and a warning banner says "The 200 most cited domains are listed of N. Raise the minimum or narrow the filters."; there is no pager yet (Q8). The search box reads "Search listed domains" and filters the listed rows by name on the client; the API has no search, so it never looks past them. This changes plan question Q9 (it was to be left out): `DataTable` cannot hide its search, and the label says what it does.

As built (Pages tab, 2026-11-13, WP-21): `sources/pages` with `limit=200`, the same sort, minimum and compare, and `filter[registrable_domain]` from the Domain filter (a text filter with the operator "equals", present on this tab only; its text is lower-cased, because registrable domains are). Columns: Page (the address with its host always drawn, and the title), Role, Units, Share, Change, one share column per engine, Status, First seen, Last seen, Cited with (domain), Answers and Prompts (hidden). First and last seen are in the project's time zone. The pages route returns no `by_role_by_engine` (its `include` takes `series` only), so the engine totals for Share by engine come from the scope read, and the Pages read does not ask for series: there is no Trend column. Cited with is the domain's, not the page's: the header says "Cited with (domain)", the pages route answers 422 for `include=cited_with`, so it is joined from a domains read (`include=cited_with`, `limit=200`, same scope) by registrable domain and role entity, and a page whose domain is not among the 200 most cited says "Outside the 200 most cited domains". The search box reads "Search listed pages" and matches the address and the title of the listed rows.

Above the Pages table, the card "Prompts with no own page cited" reads `sources/prompts` with `filter[own_cited]=false`, the first keyset page of 10 pairs. The route has no total, so a full page says "10 or more prompt and engine pairs cite no page of yours", and "More pairs are not listed" below the list. Each pair is a row in words: the prompt text (from the prompts list, one page of 200, matched by id; an unknown prompt shows "Prompt {first 8 characters of its id}, text n/a"), the engine, "none of N answers cites an own page", and "N cited instead", a count that opens up to five domains with their units. Those domains come from one `sources/domains` read for each of the first 10 rows (that prompt and engine, competitor and third party roles, `limit=5`), and the count is n/a, never 0, until its read lands or when it fails (with a retry). The list scrolls inside the card (about four rows are in view). The card has its own loading, empty ("Every prompt has an own page cited") and error states and leaves the table alone when it fails.

As built (export, 2026-11-13, WP-21): Export CSV is client side, over the rows the tab has loaded, after the tab's local search; it is disabled with its reason while the rows load, when there are none, and, on Domains, while the names behind Cited with load. The file is a CSV with a byte order mark and the name `citations-<tab>-<from>-to-<to>.csv`. Numbers are numbers. A share is a percent to two decimals ("Source share (%)") with "Citation units" and "Total citation units in scope" beside it. Each engine in scope has a "Citation units on {engine}" column, with 0 where the row has no unit on that engine. "Change in share (points)" is there only with the comparison on. Domains: Domain, Role, Citation units, Source share (%), Total citation units in scope, Answers, Prompts, the engine columns, the change, Cited with. Pages: URL, Title, Domain, Role, the same figures, First seen and Last seen as the ISO timestamps the API gives. Every text goes through `safeText`, so a spreadsheet does not read it as a formula. The toast says "N of M domains exported" (or pages), M being every row the scope has, so a list cut at 200 or by a search is never taken for the whole scope.

As built (layout, states and mocks, 2026-11-13, WP-21): from `lg` up the page fills `h-page-body`, the tab bodies scroll inside it and the table takes what is left. Below `lg` the whole page scrolls and a table keeps a 24 rem box. The strip's context line carries a tip, so "all engines" is never clipped by the cell. The saved views are Default, Own domain, Competitor sources and Third party sources, which set `role`; the keys a view governs are `tab`, `engine`, `role`, `topic`, `branded`, `cmp`, `min`, `sort`, `domain`, `cols` and `density`. No engine on says "No engine is on" with a link to Engines; no answers says "No citations yet" with a link to Topics and Prompts; answers that cite no source say how many were read; a filter, the minimum or the search that leaves no row names the filters and offers Clear filters. There is no `RefetchBar` component (the brief named one): each part keeps its rows and shows its own refetching state. The mocks (`apps/web/src/mocks/handlers/citations.ts` and `citations-model.ts`) answer six routes: `sources/domains`, `sources/pages`, `ai/citations`, `sources/changes`, `sources/diversity` and `sources/prompts`; `sources/domains/{registrable_domain}` is WP-22's. The Eventus data set has 27 domains and 63 pages. Neither mock world has a New or a Lost row.

As built (limits and compromises, 2026-11-13, WP-21):

- The MetricInfo "Methodology" link is the constant `METHODOLOGY_HREF = '/methodology'` in `lib/citations/methodology.ts`. No such page exists yet, so the link is dead. The coordinator tracks it as F-24 (a small static page from doc 16, to be built before release). Change that one constant if the route differs.
- Engine column headers (both tables, and the prompt tab's engine counts) are text, because the table headers take strings only (F-20), and they truncate ("CHAT..."). The Effective sources label is clipped by its info icon (the shared `MetricStrip`).
- The saved view menu reads "Default (edited)" on the Pages tab and with `density=default`, because `tab`, `density` and `cols` are view keys (decision D14).
- The favicon service (`https://www.google.com/s2/favicons?domain=<host>&sz=64`, from the shared `URLCell`) answers 404 for the invented hosts of the mocks, so the placeholder shows.
- Backend asks, each removing a workaround: `meta.previous_citation_units` and `previous_by_role` (F-18; removes the previous read); a `last_observed_at` in `meta` (Q4; removes the latest citation read behind "Updated"); `cited_with` on page rows (Q6; ends the join and the "Outside the 200" case); top domains on `sources/prompts` rows (Q16; removes up to 10 reads of the card); categories (WP-60).
- Not checked: the New badge and the Lost state in a browser (the mocks have none); the page against the dev API; the sidebar drawer at 390 px. The real "View all" link was driven by URL in e2e, because Eventus cannot be served in the e2e build (the seed is development only).

As built (New and lost, flags, country and mobile rows, 2026-11-14, WP-22): the New and lost tab is the third entry of `CITATION_TABS` (`tab=new-lost`), code in `features/citations/new-lost/`. It shows one list at a time through a `SegmentedControl` named "New or lost" (view semantics), with "New" and "Lost" and the count of each in its radio. The key is `kind`: `kind=lost` is written, New is the default and is not. Both lists are always read, so each segment has its count; when the list that is not shown cannot be read, its segment says n/a and a warning banner says so, with Retry, while the shown list stays. The tab has the minimum select and the search of the other tabs (the search finds a listed domain by name and never looks past the listed rows). The rule is in `MetricInfo`: "Lost after 0 units in 2 following windows, having had at least N units before them", and for New the minimum and the days before the window, with the answers and the range as the denominator.

The shared read: the strip and the tab ask for one query key, `sources/changes` with `kind`, `min_support` and `limit=100` (`CHANGES_LIMIT`), built by `useChangeList` in `citation-reads.ts`; `useChangeCounts` (the strip) delegates to it with the role filter cleared. With no role filter each kind is therefore one request, not two. The read is good for 5 minutes (`staleTime`), is not repeated when the window gets focus, and keeps its last page on screen while another scope is read. With a role filter the tab asks its own read and the strip keeps the whole scope. `kind=lost` reads three windows (the asked one, the one before it and the support window before those), so a 28 day window reads 84 days and a 92 day window reads 276. The Lost list says so in one line above the table ("Lost sources read N days of answers, three windows of M days, so this list can take a moment"), with the days worked out from the read's `meta`. The mocks have 92 days of history, so Lost is empty for any window over about 30 days.

The cap: at most 100 rows are listed. When the API's total is higher, a warning banner says "The 100 sources with the most units are listed of N. Raise the minimum or narrow the filters." There is no pager, as with the 200 domains (Q8). With `previous_answers` 0 no row is listed and both counts are n/a ("The previous period has no answers, so nothing is new"; for Lost "The earlier periods have no answers, so nothing can be lost"). That test reads the previous period only; the API gives no answer count for the Lost support window, so a Lost list can be empty for lack of history without saying so (backend ask in the hand-over list). Columns: for New, Domain, Role, Citation units, First cited and Last cited (the project's time zone); for Lost, Domain, Role and Units before it went quiet (its tooltip names the support window). They are counts only: a source that has just started or stopped has no earlier or later share, so there is no share and no change column, and Own is marked by its Role badge and the row tint as on Domains. New and Lost are neutral outline badges, with no status colour. The server orders the list by units and the table keeps that order (no sort). A row click or Enter opens the domain inspector, and the listed domains are the J and K order. The saved `cols` is cleared on a tab change and on a kind change, since the three tables have different columns.

The Export decision: Export CSV is hidden, not disabled, on this tab. The export rows type covers Domains and Pages only (plan D7), and the tab takes back any rows a previous tab handed the button.

The flag toggles (WB-CIT-18): two enum filter fields on every tab, in Branded's pattern. "Unresolved redirects" has the one option "Include unresolved redirects" (`redirects=include`) and "Engine links" has "Include engine-internal links" (`internal=include`). Both are off by default (owner decision O1), show as filter chips and are cleared by Clear filters. `kind`, `redirects` and `internal` are view keys, so "Default (edited)" shows when one is set. `toFilters` carries them as `includeUnresolvedRedirects` and `includeEngineInternal`, and every aggregate read (domains, pages, diversity, changes, prompts and the domain detail) sends `include_unresolved_redirects=true` or `include_engine_internal=true` only when the flag is on. They are never sent to the citations list route (`citationListQuery`): `ai/citations` keeps the flagged citations the aggregates leave out and answers 422 for either flag, in the real schema and in the mock. `include_engine_internal` changes no figure yet: nothing sets the engine-internal flag until ingest does (sources-additions contract, O10), so switching it on returns the same numbers today.

The country scope (WB-CIT-21, WB-NAV-08): the key is `country`, two capitals (`parseCountry` in `lib/locations/country-scope.ts`; "de", "DEU", an empty value and a list all read as every country). The control is the shared `CountryScopeControl` (`components/app/scope/country-scope-control.tsx`), drawn in the top bar after the date range. Its choices are the countries of the project's prompts, read from the first 200 prompts (`promptTextsQuery`, the read the "no own page" card shares, through `useCitationCountries`), plus the chosen country, so a link's country that no prompt has is kept and can be left. While a country is set a line under the filter row reads "Only the prompts set in Germany are read. Prompts with no country are left out." The hide rule: nothing is drawn when no prompt has a country and none is chosen; with one country and none chosen the control is a label, not a button. The country goes to every read as `filter[country_iso]`, the citations list included, and a change keeps the old rows on screen while the new ones are read. It is scope, as the date range is: it is not a view key (a saved view never sets it, and "Default (edited)" does not show for it), and Clear filters leaves it, because the filter bar clears only its own fields. A page that adopts the control keeps `country` in its own URL keys, calls `parseCountry` and sends `filter[country_iso]`.

The mobile lists (WB-CIT-20): below 768 px each of the three tabs is a `DataTableList` of 56 px two-line rows (`LIST_ROW_HEIGHT`), in `features/citations/mobile-rows/` (`CitationListShell`, `DomainList`, `PageList`, `ChangeList`, and the pure line builders in `list-lines.ts`). Line 1 is the identity (the registrable domain, or a page's title, or its address when it has no title, as text) and one value: the source share on Domains and Pages, the units on New and the units before it went quiet on Lost. Line 2 is the role with the counts behind the value ("Third party, 1,912 of 18,420 units"; New: "role, first cited date"; Lost: "role, quiet for 2 windows"), and the share change in points, neutral, when the comparison is on. A share is never shown without its counts, and one that cannot be told reads "Share n/a", never 0%. Domains are flat on a phone: a domain does not expand, its pages are in its inspector. There is no checkbox, sparkline or row action. A row is one button that opens the inspector as a sheet: the domain for Domains and New and lost, the source for Pages. Each tab keeps its reads, the server sort, the minimum and the search; the List and Table switch shows on a narrow screen that is not touch-primary (`useCitationListLayout`, which also keeps the table from 768 px up).

The fixtures: `apps/web/src/mocks/handlers/citation-change-fixtures.ts` (`withChangeFixtures`, called once in `citations-model.ts`) swaps the filler citation `news.example.com` inside the same answer, so no answer, unit or total changes. In the answers within 4 days of the newest run it becomes `agency-radar.example` (`NEWCOMER`), and in the answers 60 to 80 days before it becomes `legacy-seo-wiki.example` (`FADED`). With the default 28 day window the first is New and the second is Lost, and the `example.com` row is in neither; any other window length shows other results. Only the Fynix world has the filler, so the Eventus data set still has no New or Lost row. This closes the WP-21 limit "the New badge and the Lost state in a browser": the Fynix mock now has one New and one Lost row, which `apps/web/e2e/flows/ai-citations-inspectors.spec.ts` drives. The line "Neither mock world has a New or a Lost row" above is true of Eventus only.

### 9.8 Competitor Intelligence (T2 variant)

Route `/competitors`, tabs Comparison, SEO, AI, Candidates. Comparison tab:

```text
| Competitors  [View: Default v]                                            [...] [Add competitor]     |
| SEO updated 2h ago · AI updated Sep 28, 02:10 · 5 tracked competitors                                |
| Comparison   SEO   AI   Candidates 6                                                                 |
| [vs previous period v] [Engine: ChatGPT v] [+ Filter]                                                |
+------------------------------------------------------------------------------------------------------+
| Channel summary                                                                                      |
| Metric                        Northwind  HubSpot    Pipedrive  Zoho       Freshsales Salesforce      |
| SEO share of voice (top 20)   18.2%      24.0%      9.6%       6.1%       3.2%       11.8%           |
| SEO visibility (vol-weighted) 31.4%      40.1%      14.8%      9.9%       5.1%       22.0%           |
| Average rank                  9.1 (612)  6.2 (540)  12.4 (301) 15.0 (188) 17.7 (92)  8.8 (402)       |
| AI share of voice, ChatGPT    27%        33%        12%        8%         4%         16%             |
| Mention rate, ChatGPT         34%        41%        16%        11%        5%         22%             |
| Recommendation rate, ChatGPT  18%        22%        9%         6%         n/a        10%             |
| Citation share, ChatGPT       9.1%       11.0%      3.2%       1.9%       0.8%       4.4%            |
+------------------------------------------------------------------------------------------------------+
| By topic   Metric [AI mention rate v]                                          Engine: ChatGPT       |
| Topic                         Northwind  HubSpot    Pipedrive  Zoho         Freshsales Gap vs leader |
| CRM for startups              47.2%      58.1%      22.4%      18.0%        9.3%       −10.9 pts     |
| CRM pricing                   31.0%      29.5%      12.2%      Insufficient n/a        0 pts         |
| Sales pipeline                22.8%      41.6%      44.0%      12.5%        6.1%       −21.2 pts     |
+------------------------------------------------------------------------------------------------------+
| HubSpot ahead in both channels: 37 keywords [v]  | Source overlap with HubSpot: Jaccard 0.42         |
| Keyword              Ours  Theirs  AI SOV gap    | Domain        Units with them  With us            |
| hubspot alternatives   14       1     −18 pts    | g2.com                   611      402             |
| best crm for startups   3       1      −6 pts    | capterra.com             388      201             |
```

| Region | Component | Notes |
|---|---|---|
| Header | `PageHeader`, tabs, `SavedViewMenu` | Primary "Add competitor" opens the entity editor; adding states the SOV boundary effect |
| Channel summary | `DataTable` (entity columns, metric rows), own brand first with `chart-1` swatch | SEO and AI rows separated by a group header row; AI rows follow the Engine scope (one engine at a time) |
| By topic | Entity comparison table ([23-application-patterns.md](23-application-patterns.md) section 6.1) with `MetricSwitcher`: AI mention, AI citation, AI recommendation, SEO visibility, Average rank, Share of voice (SEO or AI per the metric group) | Highest value per row in weight 500; gap column colored only when detectable |
| Ahead in both | `DataTable` capped at 10 for the competitor chosen in the panel title menu | Links to Matrix preset view |
| Source overlap | `SimpleTable` (C7) | Top 10 shared domains |

The SEO and AI tabs hold the single-channel detail (keyword gap counts and lists; per-engine SOV trends). Candidates is a T6 list of untracked brands and domains with "Track".

### 9.9 SEO and AI Matrix (T2 with chart region)

Route `/matrix`, tabs Keywords, Clusters, Pages.

```text
| Matrix  [View: Default v]                                          [Edit thresholds] [...] [Export]  |
| SEO updated 2h ago · AI updated Sep 28, 02:10 · 1,000 keywords, 986 checked                          |
| Keywords   Clusters   Pages                                                                          |
| [Desktop v] [AI metric: Mention rate v] [+ Filter]                                                   |
| Definition: AI presence = equal-weight mean of own mention rate on ChatGPT, Gemini, AI Overview.     |
| SEO strong: rank 10 or better; weak: worse than 20 or not in top 20.                                 |
| AI strong: 50% or more; weak: 10% or less.                                                           |
+------------------------------------------------------------------------------------------------------+
| AI strong, SEO weak     | Strong in both          | Scatter: x organic rank (better →), y AI presence|
| 9 kw · 7.1K vol         | 41 kw · 58.2K vol       | 100% :  .     :   .      o   O  o    .   o       |
+-------------------------+-------------------------+ ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~   |
| Weak in both            | SEO strong, AI weak     |  50% :- - - - - - - - - - - - - - - - - - - -    |
| 212 kw · 71.0K vol      | 84 kw · 96.4K vol       |      :  o  .   O   .  :  o  .  O   o   .         |
+-------------------------+-------------------------+  10% :- - - - - - - - - - - - - - - - - - - -    |
| Near threshold 133      | Insufficient AI 57      |   NR : oOo . o  .  O  .   o  .   o   O           |
| Not tracked in loc. 12  | Quadrant filter: none   | x: NR 100 50 20 10 3 1 (NR = not ranking)        |
+-------------------------+-------------------------+--------------------------------------------------+
| [Search /]  1,000 keywords                                         [Density v] [Columns] [Export]    |
+------------------------------------------------------------------------------------------------------+
|                             SEO                       AI              Context                        |
| Keyword               Vol  Rank     Δ  AIO          CGPT   Gem  Mode  Owned page Leader SEO Condition|
+------------------------------------------------------------------------------------------------------+
| best crm for st..  12,400     3    ↑5  Cited #2      47%   12%   n/a  /pricing   HubSpot 1  n/a      |
| crm software fo..  33,100     7    ↓1  Not cited      0%    0%    0%  n/a        HubSpot 2  Top 10,..|
| crm pricing           880   >20  Lost  Not cited     31% 3 obs   22%  /pricing   Zoho 4     Cited, ..|
```

| Region | Component | Notes |
|---|---|---|
| Header | `PageHeader` with tabs; the definition line is part of the header meta area and always visible (also in exports and screenshots) | "Edit thresholds" opens a popover with the four thresholds and engines; changes write the URL |
| Quadrant summary | `QuadrantSummary` (2 x 2 `MetricCard`, the one justified card grid) plus unclassified counts | Clicking a quadrant filters scatter and table (`quad=` as a filter chip "Quadrant: SEO strong, AI weak") |
| Scatter | `ChartFrame` 480 px (min 400), [15-data-visualization.md](15-data-visualization.md) section 8 | Box select into the table; hollow points for insufficient |
| Table | `DataTable` of `SEOAIComparisonRow` with column group headers (SEO, AI, Context) | `OpportunityStatus` in "Condition"; row opens keyword inspector |

Layout: quadrant summary and scatter share one row (`grid-cols-[minmax(0,1fr)_minmax(0,1fr)]` at 1440; stacked below 1280 px). Below 1024 px the scatter is replaced by the summary and table ([15-data-visualization.md](15-data-visualization.md) section 8). The chart region scrolls away; the table header then sticks under the page header (the matrix page scrolls as a document until the table, whose body then scrolls).

### 9.10 Page Intelligence (T3)

List: `/seo/pages` (Landing pages tab, T2): columns Page (`url`, host hidden), Keywords ranking (`count`), Average rank (`rank`, with `n`), Top 10 (`count`), Volume represented (`volume`, Estimate), AIO citations (`count`), ChatGPT, Gemini, AI Mode citation units (`engineGroup`), Retrieved not cited (`count`, ChatGPT), GSC clicks (`count`, labeled), Trend. Detail: `/seo/pages/[urlId]`:

```text
| /pricing                                                   [Copy URL] [...] [Visit page ↗]           |
| Northwind CRM pricing and plans · northwind.com · Updated 2h ago                                     |
| [Last 12 weeks v] [vs previous period v]                                                             |
+------------------------------------------------------------------------------------------------------+
| SEO            |AI Overview     |ChatGPT         |Gemini          |AI Mode         |GSC clicks       |
| 14 keywords    |22 checks       |31 units        |9 units         |12 units        |4,120            |
| avg rank 5.8   |cited, 12 kw    |18 prompts      |7 prompts       |9 prompts       |Google-reported  |
+----------------+----------------+----------------+----------------+----------------+-----------------+
| SEO: keywords in top 10 | AIO citations           | AI citation units       | GSC clicks             |
| ~~~~~~~~~~~~~~~~~~~~~~~ | ~~~~~~~~~~~~~~~~~~~~~~  | ~~~~~~~~~~~~~~~~~~~~~~  | ~~~~~~~~~~~~~~~~~~~~~~ |
| Small multiples: shared time axis, own y axis per channel, 140 px each                               |
+------------------------------------------------------------------------------------------------------+
| Keywords ranking with this URL       View all 14 | Prompts citing this URL               View all 18 |
| Keyword                 Rank  Δ    Volume  AIO   | Prompt                    Engines        Units    |
| crm pricing plans         2  ↑1   2,900  Cited #1| "how much does a CRM c.." ChatGPT, Mode      6    |
| crm software for sm..     7  ↓1  33,100 Not cited| "cheapest CRM for sma.."  ChatGPT            4    |
+--------------------------------------------------+---------------------------------------------------+
| Associated mentions (same answer block)          | Retrieved, not cited (ChatGPT)                    |
| Northwind 41 · HubSpot 12 · Pipedrive 5          | 23 of 54 retrievals not cited                     |
| Association, not proof the page says this.       | Prompts: "best CRM under $50" ...                 |
```

| Region | Component | Notes |
|---|---|---|
| Header | `DetailPageHeader`; `h1` is the path; title (escaped) and host in the meta line | `ExternalLinkButton` "Visit page" (the live URL; "Open page" is reserved for the inspector action that opens a full page, [16-drawers-dialogs-popovers.md](16-drawers-dialogs-popovers.md) section 2.1) is the primary-position action but uses `secondary` (it leaves the product); no `primary` |
| Strip | `MetricStrip` `md`, one item per channel | Six channels fit one strip; `MetricCard` not needed |
| Trends | Small multiples (`grid-cols-[repeat(auto-fill,minmax(280px,1fr))]`), 140 px, one per channel, separate y axes | Never one chart with mixed units |
| Tables | Two capped `DataTable`s | Keyword rows open the keyword inspector; prompt rows the prompt inspector |
| Associated mentions | `SimpleTable` with the fixed caveat line | [15-seo-ai-correlation.md](../15-seo-ai-correlation.md) section 6 wording |
| First-party | GA4 AI referral sessions (two classifiers side by side) appear as a third row of panels when connected | Source chips on every first-party value |

Layout on the T3 grid (section 5): the small multiples and the two tables take the evidence column; associated mentions, retrieved not cited and first-party panels stack in the right rail.

### 9.11 Discover (T6)

Route `/discover/keywords`.

```text
| Discover  [View: Default v]                     [...]       | Keyword candidate       [^][v][...][x] |
| Updated Mon 06:00 · 24 new keyword candidates               | crm for nonprofits                     |
| Keywords 24   Prompts 12   Opportunities                    | Sources: Related searches, GSC         |
| [Source: any v] [+ Filter]                                  | Suggested because: related to 3 tracked|
+-------------------------------------------------------------+----------------------------------------+
| [New 24][Accepted][Snoozed][Rejected]  [Search /]  [Cols]   | Volume   KD    AI demand  GSC impr.    |
+-------------------------------------------------------------+----------------------------------------+
| [ ] Candidate            Sources      Vol    KD  Intent     | 2,900    22    Estimate   1,240        |
+-------------------------------------------------------------+ Estimate          low        28 days   |
| [ ] crm for nonprofits   Related, GSC 2,900  22  Commerc.   +----------------------------------------+
|     related to 3 tracked keywords · GSC 1,240 impr.         | Source detail                          |
| [ ] crm with email mark..  PAA        1,600  35  Commerc.   | Related searches for "best crm for     |
|     PAA on "best crm for startups" (4 of 7 checks)          | startups" (Sep 22, Sep 29)             |
| [ ] simple crm             Fan-out      880  18  Informa.   | GSC query: 1,240 impressions, pos 18.4 |
|     ChatGPT searched this in 6 of 12 answers                +----------------------------------------+
| [ ] ...                                                     | Opportunity score 0.62 (i)             |
|                                                             | Sorting aid, not a KPI                 |
|                                                             +----------------------------------------+
|                                                             | [Reject r]  [Snooze s]  [Accept a]     |
```

| Region | Component | Notes |
|---|---|---|
| Header | `PageHeader` with count tabs Keywords, Prompts, Opportunities | Prompts tab adds primary "Generate prompts" |
| Status | `SegmentedControl` in the toolbar, next to the result count | `status=new` default |
| Table | `DataTable`, Comfortable density (40 px rows, set by the screen for its two-line rows; every other table opens in Compact); second line is the evidence summary in `type-meta` | Keyword columns: Candidate, Sources (neutral chips, max 2 then "+1"), Volume (Estimate), KD, CPC (chooser), Intent, AI demand (Estimate, chooser), GSC impressions (28 days), Competitor best rank (chooser), Opportunity score (chooser, with factor popover), Data as of |
| Evidence panel | `Inspector` (no "Open page": candidates have no full page): strip with volume, KD, modeled AI demand (Estimate), GSC impressions; source detail per source; near duplicates; triage footer (the one inspector footer outside edit mode) with `Kbd` hints | Prompt candidates show "Generated phrasing, not an observed user prompt" or "Bing grounding phrase, not a user prompt" at the top; no volume column |
| Bulk bar | Accept, Snooze, Reject, Assign group, Tags, Topic, Intent, Priority, then "Promote to tracked" | Promote dialog: location, device (both creates two), depth profile, group, quota impact, daily cost estimate |

The Opportunities tab lists `OpportunityStatus` conditions (section 7.3 of [23-application-patterns.md](23-application-patterns.md)) and publisher opportunities with the same triage actions (Accept adds to a work list; it creates nothing tracked).

### 9.12 Integrations (T5)

Route `/integrations/google` (`/integrations` and `/integrations/gsc` redirect there, keeping the query string). One Google login is one connection with one consent for Search Console and GA4, so there is one page and one Connect button. The tabs are Google, Bing, Cloudflare and Imports; there is no GA4 tab, and Bing, Cloudflare and Imports are listed as not available yet.

```text
| Google                                                                              [Reconnect] [...] |
| Connected as analytics@northwind.com. Search Console: sc-domain:northwind.com. GA4: no property chosen.  |
| Google   Bing   Cloudflare   Imports                                                                    |
+---------------------------------------------------------------------------------------------------------+
| [!] Reconnect needed: Google no longer accepts the saved sign-in ...   (only when re-auth is required)   |
+---------------------------------------------------------------------------------------------------------+
| Connection                                                                                              |
| Status  [Connected]   Account  analytics@northwind.com   Connected by  M. Keller   Since  Mar 4, 2026   |
+---------------------------------------------------------------------------------------------------------+
| Access                                                                                                  |
| Read search performance for Search Console properties                                                   |
| Read reports and the property list of Google Analytics   [Not granted]   (when the person unticked it)  |
| Identify the Google account that connected                                                              |
| Cannot modify properties, sitemaps or settings                                                          |
+---------------------------------------------------------------------------------------------------------+
| Search Console property                                                                                 |
| Property  sc-domain:northwind.com  [Domain]  Change                                                     |
+---------------------------------------------------------------------------------------------------------+
| GA4 property                                                                                            |
| GA4 sessions from AI assistants are synced daily; choosing a property starts the first import.         |
| Choose a GA4 property                                                          [Reload list]            |
| Property                                  Account                                                       |
| Northwind website  properties/398844007   Northwind Ltd                                       [Choose]  |
+---------------------------------------------------------------------------------------------------------+
| Last sync      |Coverage        |Rows imported   |Next sync        |   (Search Console only)            |
| Sync history                                                                                            |
```

| Region | Component | Notes |
|---|---|---|
| Header | `PageHeader` with `TabNav` per source | No primary while connected and healthy; "Reconnect" becomes primary when re-auth is required; "Disconnect Google" is in More, below a separator, and its question names Search Console and GA4 |
| Re-auth | warning `Banner` above the Connection region | One banner for the whole connection: re-auth stops both products. The properties are kept and cannot be changed until it works again |
| Connection | `ConnectionStatus` | Status, account, who connected it, since when. No property here: each product has its own section |
| Access | `ScopeList` | Plain-language scopes, raw strings in tooltips. A product permission the person unticked on Google's consent page stays listed with a "Not granted" badge |
| Search Console property | `section` with the chosen property and "Change", or the picker | The picker keeps its behaviours: Domain suggested first with the primary button, unverified entries disabled, an overlap warning, a property linked to another project disabled |
| GA4 property | `section` with the same states | The picker lists properties with their Analytics account and type, suggests nothing (no domain matching) and disables a property another project uses. The section says GA4 numbers are synced daily |
| Not granted | the section's body | "Search Console access was not granted" or "Google Analytics access was not granted", with "Reconnect" for those who manage connections. A property kept from before is named, and not read |
| Sync status | `MetricStrip` `md`, one per product with a property, with `SyncStatus` (last synced, Sync now) beside it | Search Console: last sync, coverage, rows, next sync. GA4: last sync, data through, next sync. Coverage never implies completeness beyond the window |
| History and errors | `EventTimeline` and `DataTable` | Search Console only; shown for a property that has never synced; error messages escaped |

Each product section has its own state (not chosen, picker, chosen with Change, access not granted, nothing to choose from while re-auth is required or for a reader), so a connection can have Search Console and not GA4. Nothing on this page combines first-party data with synthetic observations; data views live under their own routes ([20-frontend-specification.md](../20-frontend-specification.md) section 5.15).

### 9.13 Settings (T4)

Route `/settings/engines` (project settings, Engines).

```text
| Project         | Engines                                                                            |
|  General        | Engines observed for this project's prompts. Changes apply from the next run.      |
|  Entities       +------------------------------------------------------------------------------------+
|  Domains        | Engine              Class         Enabled  Replicates  Locations                   |
|  Taxonomy       | ChatGPT             Consumer UI   [x]      [3 v]       United States               |
|  Engines        | Gemini              Consumer UI   [x]      [1 v]       United States               |
|  Schedules      | AI Mode             SERP AI       [x]      [1 v]       United States               |
|  Alert rules    | AI Overview         SERP AI       from SERP checks (Rankings schedule)             |
|  Retention      | Perplexity API      Official API  [ ]      Phase 14 benchmark                      |
| Workspace       +------------------------------------------------------------------------------------+
|  General        | [i] Estimated cost change: +$42.10 per month (Estimate, price book Sep 2026).      |
|  Members        |     Gemini replicates 1 → 3 adds 2 observations per prompt per week.               |
|  API keys       +------------------------------------------------------------------------------------+
|  Budgets        |                                                                                    |
|  Costs          |                                                                                    |
|  Operations     | 1 unsaved change                                 [Discard] [Save changes]          |
```

| Region | Component | Notes |
|---|---|---|
| Header | `PageHeader` title "Settings" (92 px to the first block, not drawn) | Breadcrumb in top bar names the section |
| Local nav | `SettingsNav` 200 px | Project and workspace groups ([11-navigation.md](11-navigation.md) section 5) |
| Form | `SimpleTable`-style editable rows with `Checkbox` (Enabled) and `Select`; booleans in a save-bar form are checkboxes, never switches ([10-forms.md](10-forms.md) section 13.2) | Class badges neutral outline |
| Consequence | Info `Banner` with the estimate delta | Appears as soon as a cost-affecting field changes |
| Save bar | `SaveBar`, sticky | Explicit save; the change affects cost |

### 9.14 Costs (T1 with tables)

Route `/{workspace}/{project}/costs`: inside the project shell, sidebar item Costs, showing the whole workspace's spend whichever project it is opened in. The header meta names the scope: "All projects in {workspace}, {month}." while the Project filter is empty (it starts empty), and "{project}, {month}." once the filter holds a project. The old workspace route `/{workspace}/costs` redirects to the first project the member can open, and stays in the workspace shell only for a member who can open none.

```text
| Costs                                                                         [Export CSV] [...]     |
| September 2026 · Workspace timezone Europe/Berlin; provider days in UTC · Updated 5m ago             |
| [Month: September 2026 v] [+ Filter]                                                                 |
+------------------------------------------------------------------------------------------------------+
| Month to date           | Projected month end (i) | Budget                  | Blocked runs           |
| $1,284.10               | $1,910.00  Estimate     | 64% of $2,000.00        | 1                      |
| Sep 1 to Sep 29         | actual plus planned     | [==========    :  ]     | AI prompts, Northwind  |
+-------------------------+-------------------------+-------------------------+------------------------+
| Spend by day, by workload           [Table] [...]            | By workload           Cost   Share    |
| ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~  | SEO rank          $612.40   47.7%     |
| ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~  | AI prompts        $498.20   38.8%     |
| stacked bars, workload order fixed, neutral legend           | Keyword research   $96.30    7.5%     |
| Actual cost from provider-reported events                    | Extraction LLM     $41.10    3.2%     |
|                                                              | Fixed infra        $36.10    2.8%     |
+--------------------------------------------------------------+---------------------------------------+
| [By provider] [By project] [Unit costs] [Budgets]                                 [Columns] [Export] |
+------------------------------------------------------------------------------------------------------+
| Provider     Endpoints  Requests   Units       Cost (USD)  Share   vs last month  Cost source        |
| DataForSEO   9          1,041,220  1,062,400   $1,196.80   93.2%   +12.4%         Provider reported  |
| OpenAI       1          18,400     22.1M tok   $41.10      3.2%    +3.0%          From tokens        |
| Hostinger    2          n/a        n/a         $36.10      2.8%    0%             Price book estimate|
+------------------------------------------------------------------------------------------------------+
| Reconciliation: provider spend vs recorded events, last run Sep 29, 00:45 UTC, difference 0.3%       |
```

| Region | Component | Notes |
|---|---|---|
| Header | `PageHeader`; meta states both timezones | Secondary "Export CSV"; no primary |
| Filter bar | Month scope; chips Provider, Workload, Project. The top-bar date range and location do not apply and are hidden | [13-filters-search.md](13-filters-search.md) section 4 |
| Summary | `CostSummary` with `BudgetMeter` | Projection labeled Estimate with method in `MetricInfo` |
| Spend chart | `ChartFrame` 240 px stacked bars by workload (categorical palette in fixed workload order, not semantic colors) plus a 360 px `SimpleTable` by workload | No area gradients, no donut |
| Breakdown | Panel with `Tabs` `variant="segmented"` (panels switch, [09-buttons-controls.md](09-buttons-controls.md) section 6): By provider, By project, Unit costs, Budgets; each a `DataTable` ([23-application-patterns.md](23-application-patterns.md) section 11.3) | Project rows show `BudgetMeter` (64 px) and `BudgetStatusBadge` |
| Reconciliation | One `type-meta` line with link to the reconciliation run | Difference above 2% shows the warning icon |

Budget editing happens in Settings > Budgets and usage (T4); the Budgets view here is read-only with an "Edit budgets" link for `budgets:manage`.

## 10. New components introduced

Components first named in this document. Components introduced in [23-application-patterns.md](23-application-patterns.md) section 16 are not repeated.

| Component | Purpose | Used in |
|---|---|---|
| `SettingsNav` | 200 px local navigation for project and workspace settings, sidebar item styling | T4 |
| `SaveBar` | Sticky form save bar with change count, Discard and Save changes, and optional estimate delta | T4, T5 |
| `ConnectionStatus` | Integration connection row: status badge, account, property, connected by, since | T5 |
| `ScopeList` | Plain-language list of an integration's access scopes, raw scope strings in tooltips | T5 |
| `TopBar` | 52 px top bar on `surface` with a bottom hairline: breadcrumb (`House` root, `ChevronRight` separators) with workspace and project menus, search field with `⌘K` hint, date range and location scope buttons, notifications, theme menu, help menu, 32 px avatar for the user menu | 9.1 |
| `Banner` | Inline notice (info, warning, negative) with icon, one or two sentences and up to 2 actions ([18-notifications-alerts.md](18-notifications-alerts.md) section 4); used for consequences, partial data, re-auth | T1, T4, T5 |
| `AuthCard` | The one panel of an auth screen: product name, title, one sentence, the form, links below | T7 |

`Banner`, `TopBar` and `Toaster` may already be specified in [16-drawers-dialogs-popovers.md](16-drawers-dialogs-popovers.md), [17-empty-loading-error-states.md](17-empty-loading-error-states.md) or [18-notifications-alerts.md](18-notifications-alerts.md); if so, those definitions win and this table only records the usage. The inspector header opens the full page with the expand icon button ("Open page", `Maximize2`, [23-application-patterns.md](23-application-patterns.md) section 4.1).

## 11. T7 Auth

**Purpose.** Get a person into the product, or back in, with one task per screen and nothing else to read: sign in, enter the second-factor code, reset a password, verify an email address, accept an invitation. No product chrome: the person has no session yet, so there is no sidebar, top bar or navigation.

```text
+-------------------------------------------------------------------------------------------+
|                                     background                                            |
|                                                                                           |
|                                  checknext.io (type-section-title)                           |
|                     +-----------------------------------------------+                    |
|                     | Sign in (type-page-title)                     |  400 px            |
|                     | One sentence (type-body, foreground-secondary)|  surface, 1 px     |
|                     |                                               |  border, rounded-lg|
|                     | [FormAlert, only after a failed submit]       |  32 px padding     |
|                     | Email                                         |                    |
|                     | [Input 40 px                                ] |                    |
|                     | Password                                      |                    |
|                     | [PasswordInput 40 px                        ] |                    |
|                     | [Sign in (primary, lg, full width)          ] |                    |
|                     +-----------------------------------------------+                    |
|                        Forgot your password? (TextLink, standalone)                       |
+-------------------------------------------------------------------------------------------+
```

| Region | Component | Size | Behavior |
|---|---|---|---|
| Page | `(auth)/layout.tsx` | Full viewport, `background` | One column centered horizontally; the column starts 48 px from the top (`pt-12`) from 640 px wide, 24 px (`pt-6`) below that, so a phone keyboard never hides the first field |
| Product name | Text, `type-section-title`, `foreground` | 24 px line | Above the panel, 24 px apart. Not a link: there is nowhere to go without a session |
| Panel | `AuthCard` | 400 px wide (`max-w-dialog-sm`), 32 px padding (`p-8`), `surface`, 1 px `border`, `rounded-lg`, no shadow | Holds the heading, one sentence and the form. 24 px between the sentence and the form |
| Heading | `h1`, `type-page-title`, focusable (`tabindex="-1"`) | | One per step: "Sign in", "Enter your code", "Reset your password", "Choose a new password", "Your email address is verified", "Join Digibranders" (or "Create your account" when the invitation cannot be described). The page title follows it |
| Sentence | `type-body`, `foreground-secondary` | At most two lines | Says what happens next, never marketing |
| Form | `FormField` groups, 16 px apart; controls at `h-control-lg` (40 px) | | One primary button, `size="lg"`, full width, last in the panel. The problem of the whole form is a `FormAlert` at the top of the panel; field problems are on the fields ([10-forms.md](10-forms.md) section 23) |
| Secondary links | `TextLink` (standalone), `type-body`; a `Button` `variant="link"` for an action on the same page ("Use a recovery code") | Below the panel, 16 px apart, centered | At most two ("Forgot your password?", "Use a recovery code", "Back to sign in", "Sign in to accept") |

**Rules.**

- One task per screen: no second column, no illustration, no marketing copy, no social sign-in buttons.
- Every screen works with the keyboard alone: the first field has focus on load; Enter submits; a failed submit moves focus to the `FormAlert`, or to the first invalid field when the problem belongs to one ([10-forms.md](10-forms.md) section 18).
- Passwords: `PasswordInput` with the show and hide button, paste allowed, `autocomplete="current-password"` to sign in and `"new-password"` to choose one. The email of an account: `type="email"`, `autocomplete="username"`, so a password manager saves the password with it; an email that only asks for a link keeps `"email"`. Codes: `OtpField` with `autocomplete="one-time-code"`, each cell after the first named "Digit n of 6". Text fields use `type-input-touch` (16 px) below 768 px so iOS does not zoom.
- When a step replaces the panel's content and has no field to focus, focus moves to the heading so the change is read ([20-accessibility.md](20-accessibility.md) section 4.3). A `FormAlert` that takes focus is not also a live region.
- A confirmation replaces the form inside the same panel (heading, one sentence, one link or button), so the person stays where they looked.
- Tokens from emailed links arrive in the URL fragment and are removed from the address bar once read ([20-frontend-specification.md](../20-frontend-specification.md) section 3.2).

**Components used:** `AuthCard`, `FormField`, `Input`, `PasswordInput`, `OtpField`, `Button`, `FormAlert`, `TextLink`.

**States:** idle; submitting (the button shows `loading` and the form cannot be sent twice, also while the next page loads); failed (form alert or field errors, the typed values kept); confirmation (the panel's content is replaced); link not valid (an `invalid_token` answer: the heading says so and offers a new link).

**URL state:** `next` on sign-in and on the second factor, passed on unchanged and checked by `safeNextPath` before it is followed.

**Responsive:** below 640 px (the `sm` breakpoint) the panel loses its border, fill and padding and fills the width inside the 16 px page gutter; the product name stays above it. Controls keep 40 px.
