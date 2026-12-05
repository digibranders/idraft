# 12. Tables

Status: Accepted (design-system v2)
Last updated: 2026-10-29

**Owner decisions of 2026-10-29: one house style for every table.** Table body text is 14 / 20 px (`type-table`, owner decision of 2026-12-05, which replaces the 12 / 16 px of 2026-10-29). Header labels are 12 / 16 px in capitals with 0.04em letter spacing, in the same tertiary color (`type-table-header`). Compact (32 px rows, `h-row-compact`) is the default density. Every column, header and cell, is left aligned, numeric types included; only the row-actions column (the "More" menu button) is right aligned. Numbers stay tabular (`num`). These rules replace the earlier 13 / 20 px text, sentence-case header labels, 40 px default rows and right-aligned numbers in sections 1, 3, 3.1, 4, 5, 6, 7 and 15; where an older line elsewhere in the design system disagrees, this section wins.
Implementation: `components/app/data-table/` built on TanStack Table v9 (`@tanstack/react-table` 9.x, `useTable` API, client sorting). Row windowing is computed in `lib/tables/row-window.ts`, not with TanStack Virtual, which the React Compiler cannot compile (25-component-inventory.md, deviation 124). Versions verified 2026-09-29 in `research/09-frontend-stack.md`.

Tables are the primary instrument of this product. There is exactly one table component for record lists, `DataTable`. Small read-only key-value tables (inside inspectors, chart data alternatives) use `SimpleTable` (section 15).

## 1. Anatomy

```
+----------------------------------------------------------------------------------------+
| Toolbar (48): [Search in table  /]   1,000 keywords                  [≡] [▥] [↓]       |
+----------------------------------------------------------------------------------------+
| Bulk bar (replaces toolbar when rows are selected):                                    |
| 12 selected  Select all 1,000 matching   [Add tags] [Move to group] [Export] [Delete] ✕|
+----+--------------------------+------+-----+----------------------+--------+-----------+
| [] | Keyword               ▲ | Rank |  Δ  | Ranking URL          | Volume | ...       |  header 40, sticky
+----+--------------------------+------+-----+----------------------+--------+-----------+
| [] | best crm for startups    |    3 |  ↑5 | /blog/best-crm-sta.. | 12,400 |           |  row 40
| [x]| crm software for small.. |    7 |  ↓1 | /pricing             | 33,100 |           |  selected
|▌[] | hubspot alternatives     |   14 |  ↓6 | /compare/hubspot     |  8,100 |           |  active (inspector open)
+----+--------------------------+------+-----+----------------------+--------+-----------+
| Footer (48): 1,000 keywords · Updated 12m ago                                          |
+----------------------------------------------------------------------------------------+
```

The whole table, toolbar to footer, sits inside one panel (1 px `border`, radius 8, [06-surfaces-borders-radius.md](06-surfaces-borders-radius.md)). The header row is the only place with vertical dividers between cells; body rows have horizontal dividers only (the `|` characters in the body rows above mark column positions, not borders).

| Part | Height | Content | Notes |
|---|---|---|---|
| Toolbar | 48 px, the panel title row height (32 px `h-control-sm` controls, 8 px vertical padding) | Table search (`SearchInput` `sm`), result count ("1,000 keywords"; on table pages the count lives here, not in the filter bar), sort summary when more than one sort key is set, density toggle, column chooser, export (the saved view menu sits in the page title row, section 11) | Page filters are not here; they live in the page header filter bar ([13-filters-search.md](13-filters-search.md)) |
| Bulk bar | 48 px | Selection count, "Select all N matching", bulk actions, clear | Replaces the toolbar in place; never floats over rows |
| Header | 40 px (`h-row-header`) | Column labels, sort state, header menus, resize handles | Sticky |
| Rows | 32 px Compact (`h-row-compact`), the default; 40 px Comfortable (`h-row`) when the user chooses it. Embedded tables are always 32 px (section 3.1) | Cells | Virtualized above 100 rows |
| Footer | 48 px (32 px controls, 8 px vertical padding) | `TableFooter`: visible count and freshness; in server mode also `Pagination` (section 12): range text ("Showing 1 to 200 of 12,480 keywords"), previous and next buttons and a page-size menu (100, 200, 500). No page numbers | Sticky at the bottom of the table region (section 12) |

## 2. Tables versus cards

| Use a table when the user needs | Use cards only for |
|---|---|
| comparison across records | grouped conceptual summaries (for example "Collection health") |
| scanning many records | small collections under 6 objects that are not compared (integrations) |
| sorting and filtering | object previews (a SERP result, a citation preview) |
| bulk actions | genuinely spatial information (matrix quadrants) |
| more than 6 records of the same type | |

Lists of keywords, prompts, citations, domains, pages, competitors, alerts, runs, tasks, costs and candidates are always tables. A reviewer rejects a card grid of analytical records ([27-design-review-checklist.md](27-design-review-checklist.md)).

## 3. Visual rules

| Element | Rule |
|---|---|
| Container | A panel: `surface`, 1 px `border`, radius 8, no shadow. The header row and the last row are clipped to the panel radius |
| Table background | `surface` |
| Header background | `surface-subtle` |
| Header height | 40 px (`h-row-header`) in record tables at both densities; embedded tables use a 32 px header (section 3.1) |
| Header text | `type-table-header` (12 / 16 px, weight 400, UPPERCASE, letter spacing 0.04em, `foreground-tertiary`); sorted column header text in `foreground`. The source strings stay in sentence case; the capitals come from the style, so a screen never types them |
| Header bottom border | 1 px `border` |
| Header cell dividers | 1 px `border-subtle` vertical line between adjacent header cells, full header height. Not drawn before the first or after the last header cell |
| Row divider | 1 px `border-subtle`, horizontal only |
| Vertical cell borders in body rows | None. Vertical dividers exist only between header cells |
| Zebra striping | **Not used.** Row dividers plus hover make row tracking reliable, and zebra conflicts with hover, selected and active states |
| Hover | Row background `surface-hover` |
| Selected (checkbox) | Row background `surface-selected`; the identity cell's key text (keyword, prompt, domain) in `primary-text` |
| Active (open in inspector) | `surface-selected`, key text in `primary-text`, plus a 2 px `primary` inset bar on the left edge of the first cell |
| Focus (cell) | 2 px inset `ring` on the focused cell (`focus-ring-inset`) |
| Expanded child rows | `surface` with 24 px indent per level and a 1 px `border-subtle` left guide |
| Group header rows | `surface-subtle`, `type-body-strong`, count and aggregates |
| Pinned columns | Same background as the row; when the body is scrolled horizontally, a 1 px `border` appears on the pinned edge (no shadow) |
| Last row | No bottom divider when the table ends before the region does |
| Cell padding | 12 px horizontal; first cell 12 px left (16 px when there is no checkbox column, matching the 16 px panel padding) |
| Text | `type-table` (14 / 20 px, weight 400; `type-table-strong` is 14 / 20 px, weight 500, for group, subtotal and total rows, in `foreground`). Table cells and body text elsewhere share 14 px. A cell component inside a table declares no size of its own and inherits the table's. A second line in a cell is `type-table` in the colour it had (secondary or tertiary), not `type-meta` or `type-label`. Small markers keep 12 px with `type-label` or `type-micro`: rank change ("↑1"), link count, AIO "#1", intent letters, badges, chips. Column headers stay `type-table-header` (12 px, capitals). Text that is not table text (a drawer list, a chart legend, a tooltip) does not use `type-table`; it uses `type-label` or `type-body` |
| URLs and domains | Geist Mono (`font-mono`) at the table size (14 / 20 px), single line, truncated with an ellipsis (`URLCell`, section 6). `type-mono` (13 / 20 px) is not used inside tables |
| Truncation | Single line, end ellipsis, full value in tooltip ([22-content-formatting.md](22-content-formatting.md) section 6) |
| Numbers | `num` (tabular figures), left aligned like every other column (section 4) |
| Empty cell | A cell is never empty for an unknown or not-applicable value: `n/a` in `foreground-tertiary` when a value is expected but missing, and the specific states of section 7.3 for unknown values ([17-empty-loading-error-states.md](17-empty-loading-error-states.md) section 1, rule 1) |

### 3.1 Density and embedded tables

| Table | Row height | Notes |
|---|---|---|
| Record table (`DataTable`), Compact density | 32 px `h-row-compact` | The default for every page table (owner decision of 2026-10-29). Stored in the saved view only when it differs (section 11) |
| Record table, Comfortable density (`default` in the code) | 40 px `h-row` | The user's choice in the table toolbar (labels "Compact (default)" and "Comfortable"), per table, stored in the saved view (section 11) as `?density=default`. A link or saved view with `?density=compact` or no density at all now means compact (32 px). A person who already chose Comfortable and has `density=default` in a saved link keeps it; one who never chose gets compact |
| Embedded table: a table that is one block inside a larger panel or inside an inspector (`SimpleTable`, inspector mini tables, detail page rail tables) | 32 px `h-row-compact`, always | No density toggle. Header labels are `type-table-header` (12 px, capitals). The own row is `surface-selected` with its text in `primary-text` (section 15) |

The header row is 40 px in every case except embedded tables, whose header matches their 32 px rows. Density changes row height only; it never changes font size.

32 px is the **minimum** row height (`h-row-compact` sets a minimum). A cell that carries a second line in `type-label` (a 16 px line, so two lines are 32 px with no vertical padding) or text that wraps makes its row taller: a two-line row is 33 px with its divider, a wrapped one more. Compact shows one line wherever a column can (the `MetricCell` sample moves to its tooltip); the exceptions are identity cells with a secondary line, such as the member name and email or a schedule name and its workload, and columns that must wrap.

## 4. Alignment rules

| Content | Horizontal | Header |
|---|---|---|
| Text, identity, URLs, badges, status | Left | Left |
| Numbers, ranks, deltas, percentages, currency, counts | Left (tabular figures) | Left |
| Dates and times in "Updated" columns | Left (tabular figures) | Left |
| Sparklines | Left | Left |
| Icon-only columns (feature icons, flags) | Left, fixed icon slots so icons align vertically across rows | Left |
| Checkbox | Center within 40 px column | Center |
| Actions | Right (the only right-aligned column) | Right, no header text |

Left alignment is an owner decision of 2026-10-29: no column type is right aligned except the row actions, in the header and in the cells, and the column types in section 5 and in `lib/tables/column-types.ts` carry no right-alignment special case. A delta column sits immediately right of its value column; together they read "7 ↓1". Units are in the header ("Volume", "Cost (USD)") rather than repeated in every cell, except percentages.

## 5. Column specification

Every column declares its type through column meta. Types fix width, alignment, sort direction, cell component and responsive priority.

| Column type | Default / min / max width | Align | Default sort | Cell |
|---|---|---|---|---|
| `select` | 40 / 40 / 40 | center | none | Checkbox |
| `keyword` | 280 / 200 / 480, flex | left | A to Z | `KeywordCell` |
| `prompt` | 360 / 240 / 640, flex | left | A to Z | `PromptCell` |
| `domain` | 220 / 160 / 360 | left | A to Z | `DomainCell` |
| `url` | 260 / 160 / 480 | left | A to Z | `URLCell` |
| `rank` | 80 / 80 / 136 | left | best first (ascending) | `RankCell` |
| `rankDelta` | 96 / 96 / 96 (the header "CHANGE" with its sort arrow needs 95 px; the first draft was 56 / 48 / 72) | left | biggest improvement first | `RankDeltaCell` |
| `count` | 88 / 72 / 120 | left | high to low | `NumberCell` |
| `volume` | 96 / 96 / 120 | left | high to low | `NumberCell` |
| `rate` | 80 / 72 / 120 | left | high to low | `MetricCell` |
| `rateDelta` | 80 / 64 / 96 | left | largest detectable change | `DeltaCell` |
| `currency` | 128 / 112 / 144 | left | high to low | `CostCell` |
| `date` | 120 / 104 / 160 | left | newest first | `DateCell` |
| `sparkline` | 88 / 88 / 120 | left | not sortable | `SparklineCell` |
| `badge` | 120 / 88 / 180 | left | A to Z | `Badge` |
| `engineGroup` (3 to 4 engine sub-columns) | 72 each | left | per engine | `EngineMetricCell` |
| `status` | 120 / 96 / 180 | left | severity first | `StatusCell` |
| `features` | 140 / 112 / 220 | left | count | `SERPFeatureList` |
| `aiOverview` | 112 / 96 / 140 | left | cited first | `AIOverviewStatus` |
| `competitor` | 160 / 120 / 240 | left | best rank or rate | `CompetitorCell` |
| `actions` | 40 / 40 / 40 | right (the only right-aligned type) | not sortable | row "More" menu |

Capital header labels with 0.04em tracking are wider than sentence case, so the minimum widths of the numeric and rank types were raised to what the sorted header needs (label, 14 px arrow, 4 px gap, 12 px padding each side), measured in Chrome on 2026-10-29: KD 60, Volume 95, CPC (USD) 106, Rank 78, Change 95, Finished 101, Ranking URL 127. A column whose label is longer than its type holds sets its own width and, where it must not be squeezed, its own `minWidth` (Priority 100 in a count column, Actual (USD) 128, Estimate (USD) 139, Best rank 112, and the Desktop and Mobile rank columns of Rankings 128, which is why the rank type's maximum is 136). At 1440 px the Rank Tracker set now leaves the Keyword column at its 200 px minimum instead of 280 px. `lib/tables/column-types.test.ts` pins them and `e2e/flows/table-style.spec.ts` measures them.

Identity columns (`keyword`, `prompt`, `domain`, `url`) take remaining width (flex) and are pinned left. At most one flex column per table.

A screen may set its own default width for a column within the type's minimum and maximum, so its visible set fits the width budget; screen column specifications are in [19-responsive-behavior.md](19-responsive-behavior.md) section 6 and [24-page-templates.md](24-page-templates.md) section 9. Types without a screen value use the default above.

## 6. Specialized cells

All cells are components in `components/app/cells/`. Full props are in [25-component-inventory.md](25-component-inventory.md); the rendering contract is summarized here.

| Cell | Renders | Tooltip | Special states |
|---|---|---|---|
| `KeywordCell` | Keyword text in `foreground`; optional trailing 12 px icons for target-URL mismatch and cannibalization flag | Full keyword, location and device | Branded keywords get a neutral `Branded` micro badge only in prompt-linked views |
| `PromptCell` | Prompt text single line; optional leading `PromptTypeBadge` hidden in compact mode | Full prompt text (max 320 px wide, wraps) | Core panel prompts show a 12 px lock icon when the panel is locked |
| `RankCell` | Integer rank from `formatRankCell`, `num`, left aligned; beyond depth renders the text `>20` in `foreground-tertiary` (not a chip); accessible text from `describeRank` ("not in top 20") | "Rank 3 · Sep 29, 02:14 · depth 20" and previous rank | `NotCollected`, stale badge |
| `RankDeltaCell` | `↑5` / `↓3` / `0` / `New` / `Lost` from `formatRankChange`; tone per emphasis rule | "Improved 5 positions (from #8 to #3). Normal movement for this keyword: up to 2 positions" | Empty on first check |
| `DeltaCell` | Signed value from `formatMetricDelta` (`+5.3 pts`) with tone | Previous value, interval, method; "Within normal variation" when not detectable | `n/a` when no comparison |
| `MetricCell` | Rate `47.2%`; Comfortable density (40 px rows, the user's choice) adds `612 of 1,296 obs` below in `type-table` with a tertiary colour (14 / 20 px); Compact density, the default, and embedded tables show the rate only | `k of n`, interval, prompts, window, method link | `InsufficientData` (hatched, "Insufficient", section 7.3); `NotApplicable` ("No AIO") |
| `NumberCell` | Exact grouped integer (`12,400`) | Exact value when abbreviated elsewhere | `n/a` |
| `DomainCell` | 16 px favicon (Citations, Sources, Competitors only), registrable domain in Geist Mono at the table size `foreground`, subdomain prefix in `foreground-tertiary`; role badge for own and competitor domains | Full host, category | Unresolved redirect flag |
| `URLCell` | Geist Mono at the table size (14 / 20 px). Host (optional, hidden when the table is scoped to one domain) in `foreground-tertiary`, path in `foreground`, middle-truncated with an ellipsis; hover shows copy and open icons (24 px targets) | Full display URL; original URL on the copy action | `Not ranking` text when empty |
| `SparklineCell` | 64 x 16 px canvas line in Compact (the default) and embedded tables, 64 x 20 px in Comfortable; 1.5 px gray (`chart-reference`) stroke, the own row in `primary` ([15-data-visualization.md](15-data-visualization.md) section 9); ranks drawn inverted; last point dot 3 px | Mini table of last 7 values and dates | Dashed flat baseline when no data |
| `EngineCell` / `EngineMetricCell` | Per-engine value (rate or status) under a grouped header "ChatGPT · Gemini · AI Mode" | Engine class (consumer UI, SERP AI), n, interval | Engine not enabled: `n/a`; insufficient: hatched |
| `EngineStatusGlyph` (inside `EngineCell` for prompt by engine status) | One glyph per engine, centered in a fixed slot: cited is a 10 px filled `primary` circle; mentioned but not cited is a 10 px circle with a 2 px `primary` ring (`border-2`); not mentioned is a 6 px `foreground-muted` dot. A legend with the same three glyphs and their labels sits in the page filter bar ([13-filters-search.md](13-filters-search.md)). Each glyph has an accessible name ("ChatGPT: cited", "Gemini: mentioned, not cited", "AI Mode: not mentioned"); the three shapes differ, so the state never depends on color alone | Engine, state, run time, cited URL when cited | Engine not enabled: `n/a`; not yet run: `Pending` |
| `EnginePresenceSquare` (per-engine presence, for example on Citations) | An 8 px square, `rounded-2xs` (2 px): `primary` fill when present, `border` fill when absent. The squares for several engines sit in one row in engine order ([14-badges-status.md](14-badges-status.md) section 4). Each square has an accessible name ("Gemini: present", "Gemini: absent") | Engine and presence count | Engine not enabled: `n/a` |
| `StatusCell` | `StatusBadge` (text plus icon) | Detail and time | n/a |
| `CitationCell` | `CitationStatus` (`Cited #2`, `Not cited`, `No AI Overview`) | Cited URL and position | n/a |
| `CompetitorCell` | Competitor name with 8 px square swatch in its chart color, and its value (rank or rate) | Competitor domains | n/a |
| `CostCell` | `formatCurrency` with 2 or 4 decimals | Unit count and unit price | n/a |
| `DateCell` | `formatTableDateTime` in project timezone (`Sep 29, 18:32`), `foreground-tertiary` in secondary columns | Detail format with timezone, relative time | Stale badge after staleness threshold |
| `SERPFeatureList` | Up to 5 fixed-slot 16 px outline feature icons; owned features in `primary-text`, present-but-not-owned in `foreground-muted`; `+2` overflow count | List of features with owned/not owned and positions | n/a |
| `AIOverviewStatus` | `Cited #2` as a positive badge (`positive-subtle` fill, `positive-text`, optional check icon); AI Overview present but the own domain not cited: a 16 px `Check` icon in `primary-text` with the accessible name "AI Overview present, not cited"; `No AI Overview` (text only, tertiary) | Citation position, number of sources, competitors cited | `Not loaded` for legacy data |

Rules:
- Cells never fetch data. They receive values from the row.
- Cells never format numbers themselves; they call `@/lib/format`. Screen reader text is the formatter's `label` field; components never compose it.
- The API contract type `MetricCell` (from `packages/contracts`) is imported as `MetricCellValue`, because `MetricCell` is also the name of this cell component ([25-component-inventory.md](25-component-inventory.md) section 1.5).
- Hover actions inside cells (copy, open) are also reachable by keyboard when the cell has focus: F2 moves into the cell's controls (section 9, "Controls in a cell"). Enter keeps opening the row.

## 7. States

### 7.1 Loading
- First load: real header plus 12 skeleton rows at the current density, with skeleton bars sized by column type (numbers short, identity long, all left aligned).
- Refetch after filter or sort change: previous rows stay at full opacity (dimming would drop text contrast below 4.5:1) with `aria-busy="true"`, the static 2 px `RefetchBar` under the header ([17-empty-loading-error-states.md](17-empty-loading-error-states.md) section 3.4), and "Updating" with a 14 px spinner in the toolbar after 400 ms. No skeleton flash.
- Pagination in server mode: the next page replaces rows with skeletons only if it takes longer than 300 ms.

### 7.2 Empty and error
Defined in [17-empty-loading-error-states.md](17-empty-loading-error-states.md). The header stays visible in all empty and error states so the user sees what the table would contain. Filtered-to-zero shows the active filters and a "Clear filters" action.

### 7.3 Unknown values in cells

| State | Cell display |
|---|---|
| Beyond depth | Text `>20` from `formatRankCell` in `foreground-tertiary` (rank cells; not a chip). Tiles, the inspector and speech use "not in top 20" (`formatRankInline`, `describeRank`) |
| Insufficient data | Hatching (the `bg-insufficient` utility): 1 px diagonal lines in `border-subtle` at 45 degrees, 4 px apart, on `surface-subtle` (no opacity color). Text `Insufficient` in `foreground-tertiary`, or the observation count ("3 obs") in cells narrower than 88 px; tooltip with counts. Tiles and the inspector say "Insufficient data" |
| Not applicable | Short text in `foreground-tertiary` naming the reason (for example `No AIO`), tooltip with the full reason ("No AI Overview in window"). Never an empty cell |
| Not yet collected | `Pending` tertiary with tooltip "First check scheduled for 02:00 CEST" |
| Error for this row | 14 px `TriangleAlert` in `warning-text` with tooltip, value if any still shown |

These are the `BeyondDepth`, `InsufficientData`, `NotApplicable` and `NotCollected` components of [17-empty-loading-error-states.md](17-empty-loading-error-states.md) section 8, which owns their rendering.

## 8. Sorting

| Rule | Detail |
|---|---|
| Header click | First click applies the column's default direction (section 5), second reverses, third clears (returns to the table default sort) |
| Multi-sort | Shift+click adds a secondary key (maximum 2 keys). Header shows `1` and `2` badges |
| Unknown values | Beyond-depth ranks, insufficient data and `n/a` always sort last in both directions |
| Indicator | 14 px arrow icon next to the label on sorted columns only; unsorted sortable headers show the icon on hover |
| Mode | Client-side when the full dataset (up to 10,000 rows) is loaded; server-side above 10,000 rows ([20-frontend-specification.md](../20-frontend-specification.md) section 4.8). The component API is identical |
| URL | Sort is written to the URL (`?sort=-volume,rank`) |
| Accessibility | Header is a `button` inside `th` with `aria-sort` on the primary sorted column; multi-sort is described by a visible sort summary in the table toolbar ("Sorted by Rank ascending, then Volume descending"), announced when the sort changes ([20-accessibility.md](20-accessibility.md) section 6.5) |

## 9. Keyboard and accessibility

`DataTable` renders native table elements with `role="grid"` because rows contain interactive cells, and implements the APG grid keyboard model with one tab stop (roving focus).

| Key | Action |
|---|---|
| Tab / Shift+Tab | Enter or leave the grid (focus returns to the last focused cell) |
| Arrow keys | Move cell focus |
| Home / End | First / last cell in the row |
| Ctrl+Home / Ctrl+End | First / last cell in the table (loads rows as needed) |
| Page Up / Page Down | Move by the number of fully visible rows minus one, same column |
| Enter | Open the row in the inspector (on an interactive cell: activate that control) |
| Space | Toggle row selection |
| Shift+Space | Extend selection range from the last toggled row |
| Escape | Close the cell action menu, tooltip or menu. Never clears the selection |
| `j` / `k` | Optional next / previous row when focus is in the grid (single-key shortcuts can be disabled in Settings > Preferences, WCAG 2.1.4) |
| `/` | On table pages, focus table search (when focus is not in an input). On pages without a table search, `/` opens the command palette in search mode ([13-filters-search.md](13-filters-search.md) section 7) |

The full grid keyboard map, including widget mode, Ctrl+A and Shift+F10, is in [20-accessibility.md](20-accessibility.md) section 6.3, which is binding where the two differ.

**Controls in a cell (as built).** A cell may hold small controls that are not the cell's value: a copy button (`app/cells/copy-button.tsx`), a link that opens in a new tab. Rankings has three: the Keyword cell's copy button (copies the keyword text), and the Ranking URL cell's link (the whole canonical address, `target="_blank"`, `rel="noopener noreferrer nofollow"`, http and https only, never another scheme and never an address with a user name or password) and copy button (copies the address exactly as the API sent it, fragment and tracking parameters included). The link is the path itself in the link color (`text-link`), underlined on hover and focus, and has no `ExternalLink` icon and no hover "open" icon: the 14 px icon would take width from a column that has none to spare (a recorded departure from section 6's `URLCell` row, [20-accessibility.md](20-accessibility.md) section 9.1 rule 4 and [20-frontend-specification.md](../20-frontend-specification.md) section 7.2; its name says "in a new tab" instead, and `nofollow` is kept). A column whose cells hold such controls sets `hasControls`, which is what makes the table's hint mention F2.

| Aspect | Rule |
|---|---|
| Tab order | The grid keeps its one tab stop. A control carries `CELL_CONTROL` (`lib/tables/grid-focus.ts`: `tabindex="-1"` and `data-cell-control`), as the row checkbox and the actions menu trigger have `tabindex="-1"`. A click, and a screen reader's own commands, still reach it |
| F2 on a focused cell | Moves focus to the cell's first control and puts the cell in widget mode. Nothing happens on a cell without controls. On a Mac laptop the key is usually fn+F2. Enter is not used for this, because Enter opens the row on every data cell ([20-accessibility.md](20-accessibility.md) section 6.3 gives Enter or F2) |
| The hint | The grid's `aria-describedby` hint (`dataTable.hint`) does not mention F2. The longer `dataTable.hintControls` replaces it only when a column shown has `hasControls`, since on a table without controls the key does nothing |
| Tab, Shift+Tab in widget mode | Step between the cell's controls, round the ends (one control: it stays). A control focused by a click is not in widget mode, so Tab leaves it as it would any button. Widget mode ends when focus goes anywhere that is not a control of the cell, which includes the cell itself (a click on its padding or its text), and does not end when the window loses focus (a link that opened a new tab, a switch to another window): the element is still the active one, and Tab goes on stepping when the window is back |
| Enter, Space on a control | Activate it (copy, open the link). They do not open the row and do not select it. A button does this by itself; on a link the browser gives it to Enter alone and Space would scroll the table, so the table takes Space on a link, does not scroll and clicks it (a held key clicks once) |
| Escape | Back to the cell at once, also while the control's tooltip is open (the table takes the key before the tooltip, which would use the first press). Never clears the selection |
| Arrows | Go back to the grid and move on from the cell, as for the other controls in cells |
| Click | A click, a Ctrl or Cmd click and a middle click on a control are the control's own: the table's row handler ignores `a` and `button` targets, and the controls stop the click and the middle click on their own as well. A click anywhere else in the cell opens the row |
| Drawn | A copy button is hidden by opacity alone (never `display: none` or `visibility: hidden`, which would take it from the keyboard and from screen readers). It shows on row hover (`group-hover`), when the cell or anything in it has focus (`group-focus-within/cell`, the cell is `group/cell`), always on a touch screen (`pointer-coarse`) and while it shows the check |
| Place | The button lies over the end of the cell (`placement="overlay"`, `bg-inherit` takes the cell's hover and selected background; the cell's content is `relative bg-inherit`), so the content gives up no width: the Keyword cell, and the Ranking URL cell when no `+N` is beside the path. It covers the last 24 px of the content while it shows. In a cell that has a marker to keep in view (Ranking URL's `+N`) it is a place of its own beside the content (`inline`, 24 px, `icon-xs`, 6 px gap), which leaves such a path about 106 px at the 180 px column, so the start of a long path is an ellipsis and its last 12 characters stay in view. The Ranking URL column is not widened for the button: at 1440 px the Keyword column has 282 px and keeps at least 280 (20-frontend-specification.md section 5.3), so 30 px more for this column would take it below that |
| Tooltips | A control's own tooltip (an `IconButton` has one, [20-accessibility.md](20-accessibility.md) section 5) shows on its keyboard focus. The cell's tooltip is a trigger around the control, and focus in the control reaches it too, so while a control has focus the cell's tooltip is off (`disabled`, which also closes one the cell's own focus had opened) and the control's is the only one. It is off only for the cell that has the focused control, and for as long as the control keeps focus (a control clicked with the mouse keeps it until focus moves on) |
| Name | The Keyword row header is named by the keyword alone (`DataTableColumn.cellLabel`), since the button's name would otherwise be read with every other cell of the row. A cell that holds a link and a button is named by its content: "Open /pricing in a new tab, and 1 more of your URLs ranks, Copy ranking URL" |
| Confirmation | After a successful copy the Copy glyph is a check in `text-positive-text` for 2 seconds (a repeated click starts the 2 seconds again, the timer goes with the button), the name is "Copied", and "Keyword copied" or "Ranking URL copied" is announced politely. If the Clipboard API is missing or rejects, a temporary read-only field is selected and copied, and when that fails too an error toast says "Could not copy. Select the text and copy it yourself." The field is put beside the focused control (in its parent element), not at the end of the page, so focus never leaves the cell and the cell stays in widget mode. Focus stays on the button |

ARIA for virtualization: `aria-rowcount` on the table is the total row count including the header row (or `-1` when unknown in server mode); each rendered row has `aria-rowindex` starting at 1 for the header. Columns hidden by priority are removed from the DOM and columns are not virtualized, so `aria-colcount` and `aria-colindex` are omitted ([20-accessibility.md](20-accessibility.md) section 6.2). Selection uses `aria-selected` on rows and `aria-multiselectable="true"` on the grid.

Drag alternatives (WCAG 2.5.7): every column header menu contains "Move left", "Move right", "Pin", "Wider", "Narrower", "Fit to content". Resize handles are also keyboard-operable separators (`role="separator"`, arrow keys change width by 16 px).

## 10. Column management

| Capability | Rule |
|---|---|
| Visibility | Column chooser popover (toolbar `Columns3` icon): columns grouped by domain (Rank, Metrics, AI, GSC, Competitors); identity column cannot be hidden; "Reset to default" |
| Order | Drag in the chooser list or in the header; keyboard via "Move up/down" buttons in the chooser and header menu items |
| Resize | 8 px hit area on the header right edge; double-click fits to content; min/max from column type |
| Pinning | Identity column is always pinned left; users can pin up to 2 more columns left; the actions column is pinned right |
| Header menu | Chevron on hover or focus: Sort ascending/descending, Filter by this column (adds a filter chip to the page filter bar, the one filtering system), Move, Pin, Resize, Hide |
| Header tooltips | Every abbreviated or methodological header (Δ, SOV, AIO, Vis.) has a tooltip with the definition and a method link |
| Persistence | Column state is part of the saved view (section 11); without a saved view it persists per user per table in the API-backed default view |

As built (2026-11-13, WP-09): the right pin is opt in. `pinActions` (off by default, so no table changes until a screen asks) makes the actions header and cells `sticky right-0`, on the same z-index tokens as the left pin (`--z-sticky` for the header, `--z-pinned-cell` for the cells) and on the row's own opaque backgrounds. A 1 px `border-l border-border` marks the edge, drawn only while columns are behind it: the table is wider than its region and the region is not scrolled to its end. There is no shadow. The state is one boolean, set in the region's scroll handler and in an effect that runs when the table or region width changes, so the table renders again when the edge appears or goes and not on every scroll event. The left pin draws no edge, as before. The identity column still leaves at least 360 px, and the pinned actions column takes 40 px more, so at least 280 px of scrolling columns remain (320 px when the table has no selection column). Row height does not change at either density.

## 11. Saved views

Saved views make an analytical setup reproducible and shareable.

| Stored field | Example |
|---|---|
| `filters` | `{ loc: 2840, dev: "desktop", topic: ["t_12"], rank: ["top3", "top10"] }` (URL keys and rank bucket ids from [13-filters-search.md](13-filters-search.md) section 5) |
| `sort` | `["-volume", "rank"]` |
| `columns` | visible ids in order, widths, pins |
| `density` | `compact` (values `default` and `compact`; `compact` is the default and is left out of the URL, `default` is written when chosen) |
| `grouping` | `null` or a column id |
| `search` | table search text (optional) |

UI: a view menu next to the page title ("View: Top 10 losses"). The menu lists workspace views, then personal views, then "Save view", "Save as new view", "Rename", "Delete", "Reset to default". When the current state differs from the saved view, the menu label shows "(edited)" and "Save" becomes available. Views are stored by the API (`core.saved_views`, [04-data-model.md](../04-data-model.md) section 11.6) and addressable by URL (`?view=<id>`); explicit URL parameters override the view's values.

Seed views per table (examples): Rankings: "Top 10 losses", "Entered top 10", "AI Overview wins", "URL changed". Prompts: "Uncited prompts", "Competitor gaps", "Low confidence". Citations: "New sources", "Competitor-only sources".

## 12. Pagination and virtualization

| Dataset size | Behavior |
|---|---|
| Up to 100 rows | Plain rendering, no virtualization |
| 101 to 10,000 rows | Full dataset loaded in 200-row pages in the background, rendered with TanStack Virtual (fixed row size per density, `estimateSize` exact, no `measureElement`, overscan 10). Client-side sort, filter and search. Footer shows "1,000 keywords" |
| Above 10,000 rows | Server-side sort, filter and pagination (cursor). Page size 200. `TableFooter` with `Pagination`: range text "Showing 1 to 200 of 48,210 keywords", previous and next buttons and a page-size menu (100, 200, 500); no page numbers. Row virtualization still applies within the page |

Pagination style ([09-buttons-controls.md](09-buttons-controls.md) section 13): the range text sits on the left of the footer in `type-meta` `num`; previous and next are 32 px square buttons (`h-control-sm`) with a 1 px `border`, radius 6, and a chevron icon; disabled at the ends. Pagination is cursor-based, so the numbered page buttons of the reference screens (with the current page in `primary-subtle` and `primary-text`) are not used.

The sticky header is CSS `position: sticky` outside the virtualized body. Horizontal scrolling happens in the table region; the identity column is pinned. Column virtualization is not used (tables have at most about 25 columns).

Column priority and responsive hiding are specified in [19-responsive-behavior.md](19-responsive-behavior.md). Hidden columns remain available in the column chooser and in the inspector.

## 13. Row interaction

| Action | Result |
|---|---|
| Click on a row (outside controls) | Opens the record in the right inspector; the row becomes active |
| Cmd/Ctrl+click or middle click | Opens the full detail page in a new tab |
| Click on the checkbox | Toggles selection (does not open the inspector) |
| Right-click | Row context menu (same items as the "More" menu) |
| "More" menu (actions column) | Open in inspector, Open full page, Copy link, domain-specific actions (Check now, Edit, Add to group), destructive actions last |
| Hover actions | Up to 2 icon actions appear at the right of the identity cell on hover or focus (for example Copy URL, Open external) |

Rows are not links (`<a>` wrapping a row breaks table semantics). Navigation is done by the row handler and the explicit "Open full page" actions.

As built (2026-11-13, WP-09): right click is built, on every `DataTable` with `rowActions`, with its own `contextmenu` handler on the row (`app/data-table/row-menu.tsx`, `context-menu.ts`), not `ui/context-menu.tsx` (25 section 3.26 does not exist; see deviation 152). The menu is the "More" menu, `Menu` opened controlled from a button of no size at the pointer, so the items, their order and their names are the More menu's. It acts on the one row, also when other rows are selected (`scope.ids` is that row's id, `allMatching` false). Right click focuses the clicked cell and does not select the row, toggle a group, open the inspector or change the active row. Escape or an outside press closes the menu and returns focus to the clicked cell, so the arrow keys move on from it. A second right click moves the menu to that row; there is never more than one open. The browser keeps its own menu for Shift plus right click, for a link, `input`, `textarea`, `select` or editable element inside the row. The `contextmenu` event the browser raises for Shift+F10 or the Menu key opens no second menu and shows no native one (the key handler already opened the More menu for that press). Ctrl plus click on a Mac raises `contextmenu` and counts as a right click. Touch: a long press of 500 ms that moves less than 10 px (Base UI's own values) opens the menu at the touch point, started on `pointerdown` for `pointerType === 'touch'` and cancelled by a move beyond 10 px, a lift, a cancel or a scroll of the region; the click that ends the press does not open the inspector. iOS Safari raises no `contextmenu`, which is why the long press is run by the table; the always-present More button stays the other touch path. The flat Rankings table has no `rowActions`, so right click is inert there until its screen supplies them (Rankings By group, Prompts, Runs and the gallery have them). `rowContextMenu={false}` leaves the browser's menu on rows. Nothing is added to the page until the menu is used.

## 14. Selection and bulk actions

- Checkbox column (40 px) with a tri-state header checkbox selecting all rows currently loaded.
- When all loaded rows are selected and more exist, the bulk bar offers "Select all 4,812 matching". Bulk actions then apply to the server-side filter scope, and the confirmation states the count.
- Maximum bulk scope: 10,000 records per action; larger scopes require an export and import workflow.
- The bar never clips an action out of sight: the actions that do not fit its width (the inspector laid over the right side of the page; the bar pads its right side by the width the card covers) go into a "More actions" menu at its end, in the same order with destructive ones last ([25 deviation 141](25-component-inventory.md)). An action that belongs last but loses nothing (Archive, which has Undo) is drawn neutral; only a destructive one is red.
- Bulk actions are ordered: non-destructive first, destructive last and separated. Destructive bulk actions always confirm with the exact count. Any bulk action over 100 rows, reversible or not, confirms in an `AlertDialog` that names the count ([20-accessibility.md](20-accessibility.md) section 2, criterion 3.3.4).
- Selection persists across sorting and client-side filtering; server-side page changes keep selected ids; a filter change that removes selected rows from the result shows "3 selected rows are hidden by filters".

As built (2026-11-13, WP-09): "Select all N matching" is covered by tests in client and server mode. Pressing it removes the button, so focus would fall to the page body; the bar's count (`<p data-slot="bulk-count" tabindex="-1">`, not a tab stop) takes focus first and stays mounted, so focus stays in the bar. A search typed into the table in client mode narrows the loaded rows, and "every matching row" is then not what is in view: while such a search is active the bar offers no "Select all N matching" and `allMatching` is false in the scope the actions receive. The choice is set aside, not dropped, and returns when the search clears; any change of the selected ids still ends it. Server mode and tree mode are not narrowed by the table's own search. The 10,000 record cap above is still open: nothing in `DataTable` or the Rankings screen enforces it, and adding one (a `Selection` limit, the backend's bulk limit) is a product call for the owner.

## 15. SimpleTable (read-only)

For inspector key-value lists, chart data alternatives, and small reference tables: native `table` semantics without `role="grid"`, no selection, no virtualization, `type-table` (14 / 20 px), 32 px rows (`h-row-compact`, always; section 3.1), header labels in `type-table-header` (12 px, capitals, tertiary) on `surface-subtle`, every column left aligned, label column `foreground-secondary` at 40% width, values `foreground`. In a ranked mini table (for example the top results in an inspector), the own row is `surface-selected` with its text in `primary-text`. Key-value lists with fewer than 8 items inside an inspector may use a description list (`dl`) styled identically.

## 16. Grouping and expandable rows

- One grouping level at most (for example Rankings grouped by keyword group, Citations grouped by domain with pages as children).
- Group header rows show the group name, count and column aggregates where they are meaningful (sum of volume, count in top 10), never averages of rates unless the API supplies the weighted value.
- Expandable rows use `aria-expanded` on the parent row and a 14 px chevron in the identity cell; Right Arrow expands and Left Arrow collapses when the row is focused.

As built (2026-11-05): the shared `DataTable` has an opt-in tree mode and no other table changes. The caller sends the rows already in display order and gives each row's tree facts through `rowTree` (level 1 for a group row or 2 for a row inside one, `expanded`, `setSize`, `posInSet`); the table is then a `treegrid`, shows the rows in the order given (it does not sort), and toggles a group row on click, Enter and Right and Left Arrow through `onToggleGroup`. `toolbarEnd` is a slot at the end of the toolbar, before the density and column controls. `identityCap` (opt-in, off by default) holds the identity column at its type maximum while the other columns can still widen toward theirs; only room left once every column is at its maximum goes to the identity column, so a table that shows few columns keeps its proportions with no gap at its right. The selection gains `indeterminateIds` (a group drawn partly ticked), `selectedCount` (what the bulk bar counts when it is keywords, not rows) and `unrenderedCount` (selectable rows the table does not draw, such as the keywords of a closed group, which are not "hidden by filters"). Two screens use it: the Keywords table (Rankings, By group view; see [24-page-templates.md](24-page-templates.md) section 9.3) and the Topics tab of Topics & Prompts, whose group rows are topics.

As built (2026-11-12, selection of Topics & Prompts): the selection gains three opt-in members, so no other table changes. `selectedLabel` is what the bulk bar says, and the live region announces, in place of "{count} selected" for a choice of something other than rows ("2 topics selected, 12 prompts"; a label that changes under the same count is announced too). `onClear` is what Clear calls in place of `onChange(new Set())`, for a choice that emptying the table's selected ids would leave behind (prompts chosen through a topic that is now closed). `headerCoversGroups` makes the header checkbox, a Shift range and the "Select all N loaded" name cover the group rows too, not only the rows inside groups, for a tree whose group rows are things to choose (topics); a row with `selectable: false` is still left out. `RecordAction`s may be given as `PromptAction`s bound to their rows by the screen (`prompt-action.ts`), and the row menus and the bar read the same list.

As built (2026-11-12): `DataTable` takes an opt-in `compactToolbar` (off by default, so no other table changes) for a toolbar whose end slot holds more than a view switch: the sort summary is read by screen readers but drawn only from 1440 px (the default draws it from 1280 px). Topics & Prompts is the one screen that uses it; its view switch is in the end slot, where Rankings has By group and All keywords.

As built (2026-11-13, WP-09): three opt-in additions, so no other table changes. Column groups: `columnGroups` on the table and `group: { id, label }` on a column (`col.*` options take it; `label` is already translated). A run of two or more adjacent shown columns with the same group id gets one group cell in a first header row (`th scope="colgroup"` with `colSpan`, 24 px `h-6`, `surface-subtle`, `type-table-header`, not focusable). Every column keeps its own header cell with its sort button and its place in the roving focus, which stays one header row. A column with no group, alone in its group (for example after the chooser hides its neighbours), the selection column and the actions column have one header cell spanning both rows (`rowSpan={2}`). When no group cell is left the header is one row of 40 px, as before; with group cells it is 64 px. Body `aria-rowindex` and `aria-rowcount` count both header rows; there is no `aria-colindex`. Third level: `RowTree.level` may be 3. A level 2 row with `expanded` is a group row (disclosure button, toggled by click, Enter, Right and Left Arrow); `expanded` is ignored on level 3, which is always a leaf. Right Arrow on an open group moves to its first row, Left Arrow on a row or a closed level 2 group moves to its parent (`tree-rows.ts`), and when a focused row goes because a group closed, focus goes to its nearest ancestor still shown. Level 3 text lines up under a level 2 group's text (an `aria-hidden` spacer; none in a two level tree). Level 3 rows and level 2 leaves are selected by the same rules as level 2 rows before, and level 2 group rows only with `headerCoversGroups`. Rows that load later (a domain's top pages) are the caller's job: it keeps `expanded` in its own state and sends a row with `selectable: false` in their place while they load; the table has no busy state. Right pin and right click are described in sections 10 and 13.

## 17. Export

Toolbar export menu: "Export CSV" and "Export XLSX" for the current filter scope (not only visible rows), including denominators, sample counts, interval bounds, depth and source labels. Up to 50,000 rows client-side in a Web Worker; above that, the API's asynchronous export with a toast and download link. Formula-injection protection is applied to every cell ([20-frontend-specification.md](../20-frontend-specification.md) section 4.8).

## 18. Performance budgets

| Operation | Budget (10,000 rows, 12 columns, CPU throttled 4x) |
|---|---|
| Data ready to first rows painted | under 150 ms |
| Client sort or filter | under 100 ms |
| Scrolling | no long task over 50 ms |
| Density toggle | under 100 ms |
| Memory | under 150 MB heap |

Techniques: memoized column definitions, stable row ids, canvas sparklines drawn by one shared renderer (not ECharts), no per-cell tooltips mounted until hover or focus, formatting cached per row.

## 19. Component API sketch

```tsx
<DataTable<RankRow>
  id="rankings"                      // persistence and saved-view key
  caption="Keywords"
  itemNoun={{ one: 'keyword', other: 'keywords' }}
  data={rows}                        // client mode; above 10,000 rows pass server={serverPage} instead (components never fetch)
  getRowId={(r) => r.trackedKeywordId}
  columns={[
    col.select(),
    col.keyword((r) => r.keyword, { header: 'Keyword' }),
    col.rank((r) => r.rank),         // depth comes from the rank observation
    col.rankDelta((r) => r.rankChange),
    col.url((r) => r.rankingUrl, { header: 'Ranking URL', priority: 2 }),
    col.volume((r) => r.volume),
    col.badge((r) => r.intent, { header: 'Intent', priority: 3 }),
    col.features((r) => r.features, { header: 'SERP features', priority: 3 }),
    col.aiOverview((r) => r.aio, { header: 'AI Overview' }),
    col.competitor((r) => r.topCompetitor, { header: 'Competitor', priority: 4 }),
    col.sparkline((r) => r.trend, { header: 'Trend', priority: 2 }),
    col.date((r) => r.updatedAt, { header: 'Updated', priority: 4 }),
    col.actions(rowActions, (r) => r.keyword.keyword),
  ]}
  defaultSort={['-volume']}
  onRowOpen={(row) => inspector.open({ type: 'keyword', id: row.trackedKeywordId })}
  bulkActions={keywordBulkActions}
  savedViews={savedViewSlot}
  {...tableState}                    // sort, density, search, status and empty states (25 section 7.1)
/>
```

`col.*` helpers apply the column type defaults from section 5, so screens never set widths, alignment or formatting by hand.

## 20. Board table

Added with WP-77 (owner approved, 2026-11-17). `BoardTable` (`components/app/table/board-table.tsx`) is the table of an analysis board such as Citations: users compare rows and open one, nothing more. It is not a `DataTable`, because the board's table differs in six ways:

| | `DataTable` | `BoardTable` |
|---|---|---|
| Toolbar | Draws its own count, density switch and column chooser | None. The panel around it (`BoardPanel` in Citations) holds the views, the search, the controls and the footer |
| Sort | Cycles each column type's first direction (`defaultDesc`) | Every column sorts descending first, ascending on a second click |
| Widths | Identity column flexible, the others by column type | Fixed pixels per column and one flexible column of at least 280 px; the table is as wide as their sum and scrolls sideways in its panel |
| Paging | Previous and next, or a client window | `onEndReached` fires 240 px before the end of the scroll, for the next page |
| Semantics | ARIA grid with cell focus and arrow keys | A plain table. The row's first cell holds a button ("Open <name>"), the keyboard way in |
| Selection | Checkboxes and bulk actions | None |

Anatomy:

- A sticky 40 px header (`h-row-header`, `surface-subtle`) and 40 px rows (`h-row`). The pinned corner header sits at `--z-sticky`, the other headers at `--z-table-header` and the pinned first column at `--z-pinned-cell`, inside an isolated scroller, so a table scrolled sideways slides under the corner.
- The first column is pinned left. Its content is the row's button. A hovered or open row keeps its ground in the pinned cell (`surface-hover`, `surface-selected`). The open row carries `data-active`.
- A header may carry a definition (a tooltip below it) and a lead (a competitor's colour dot). A column without a sort key does not sort. A cell may carry a tooltip (`purpose="label"`).
- Sorting: a click sorts descending; a click on the active descending header sorts ascending. The active header shows an arrow and `aria-sort`. The screen owns the sort state and its tie rules.
- Opening: the row's button, or a click anywhere on the row except on an element marked `data-cell-action` (a "+3" chip that opens a popover). The opener element is handed back so focus returns to it when the drawer closes.
- States: the loading skeleton rows, the error and the empty state are the screen's (`EmptyState variant="table"`, [17](17-empty-loading-error-states.md) section 2.1). A read of new rows sets `busy` (`aria-busy`) with the `RefetchBar` of the panel.

Use `DataTable` for record lists that users select, act on in bulk, filter into saved views or page through. Use `BoardTable` for a ranked board whose rows open a drawer.
