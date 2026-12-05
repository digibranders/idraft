# Excel export everywhere: design

Status: design decided (section 9: the owner delegated the open decisions on 2026-12-05). Nothing is built. Brief: `docs/superpowers/plans/2026-12-05-excel-export-research.md`.
Written 2026-12-05 against `origin/develop` at d5dda2ab.

## 1. Summary

Every Export in the app gets a styled Excel workbook next to the CSV. One shared module builds all of them, so a
page supplies data and column kinds and never touches styles. Four rules shape the design:

1. **Export means what I see.** A workbook holds the rows under the page's current filters, never more.
2. **Sheets follow the page's own groups.** Where the page already holds groups, tabs or views in one read
   (Keywords groups, Citations tabs, Site footprint tabs, AI visibility cards), each becomes a sheet. Where a tab is read
   from the server with its own filters (Internal links lists), the workbook has one sheet, as the CSV has one table.
3. **KPIs are the figures the page already shows.** The top of each sheet repeats the strip of that view. The export
   invents no metric the screen lacks.
4. **Unknown is an empty cell, never 0.** This is the house rule of the CSV files and it carries over.

The library stays `write-excel-file` (already a dependency, loaded on first use). Generation stays in the browser.
Server lists above a row cap fall back to CSV with a note (section 7).

## 2. Inventory of every Export

"Today" is what the code does now. Columns are those in the code; where a column list is not given I did not read
that builder and the build phase reads it first (marked **read first**).

### 2.1 Client-side files (the browser builds them)

| # | Page and control | Today | Columns today | Code |
|---|---|---|---|---|
| E1 | Keywords, Export menu (top bar) | CSV and XLSX. XLSX is one sheet with title, context line, 4 KPI tiles, rank colors | Keyword, Rank (device), URL, Volume, Clicks, Impressions, Difficulty, CPC, Intent, Priority, Groups, Checked | `features/rankings/rankings-screen.tsx:634`, `rankings/export/export-model.ts`, `lib/export/export-file.ts` |
| E2 | Prompts, scope Export menu | CSV and XLSX. XLSX is a second, separate builder: bold header, widths, frozen header, nothing else | Prompt, Topic, Country, Branded, Mention rate %, Mention answers, Citation rate %, Citation answers, then per engine: Mentioned, Cited, Answers | `features/prompts/export/use-scope-export.tsx`, `prompts/export-rows.ts`, `prompts/export/prompts-workbook.ts` |
| E3 | Prompts, bulk bar "Export selection" | CSV | same as E2, selected rows | `features/prompts/use-prompt-actions.tsx:479` |
| E4 | Prompts, Groups tab (prompts of chosen groups) | CSV (`groups-prompts-...`) | same as E2 | `use-prompt-actions.tsx:479`, `exportFileName(range, 'groups')` |
| E5 | Prompts, Groups by platform | CSV | Group, Prompts, per engine: rate %, counted, answers; then Gap (points), Best platform, Platforms with a rate; per engine change (points) only when a comparison exists | `prompts/topics-by-engine/topics-view.tsx:139`, `by-engine-export.ts` |
| E6 | Citations, Pages tab | CSV | URL, Title, Domain type, Brand, Citations, Previous, Prompts, Top prompt, Last cited, then Citations per engine | `features/citations/board-screen.tsx:256`, `board-export.ts` (`pagesCsv`) |
| E7 | Citations, Gaps tab | CSV | Prompt, Group, per brand (yours then each competitor): State, Cited count; Lost on, Lost to | `board-screen.tsx:261`, `board-export.ts` (`gapsCsv`) |
| E8 | Cannibalization, Export button (table in view) | CSV, built from an `ExportSpec` each view registers | Keyword view: Keyword, Location, Pages, Pages list, Impressions, Clicks, Position, Ranking page. Other views: **read first** | `features/cannibalization/cann-export-button.tsx`, `cann-export.ts` |
| E9 | Site footprint, toolbar Export (active tab) | CSV, one tab, capped at 5,000 rows | Pages: Page, Title, Domain, Answers, Volume, First seen, Last seen, Platforms. Prompts: Prompt, Platform, Volume, Pages cited, Citations, First seen, Last seen, Fan-out. Competition: Competitor, Type, Answers, Volume | `features/site-footprint/use-export.ts`, `export.ts` |
| E10 | AI visibility Overview, Export menu | CSV "Numbers": one long table of 20 columns plus the table of every card that registered one | block, project, number, engine, value, unit, numerator, denominator, n_observations, prompts, status, window_from, window_to, compare_from, compare_to, country, topic, branded, method, is_estimate | `features/ai-overview/export/export-menu.tsx:110`, `export-model.ts`, `export-registry.tsx` |
| E11 | Page search, Monitoring | CSV | Page, Tier, Health, Clicks (+before), Impressions (+before), CTR (+before), Position (+before), Queries (+before); Cannibalization keywords, Likely, Co-ranking, Unstable only when drawn | `features/page-search/monitoring/monitoring-screen.tsx:233`, `monitoring-rows.ts` |
| E12 | Internal links, Map | CSV | Page, Title, Tier, Links in, Links out, On map, Sitewide from | `features/internal-links/map/map-tab.tsx:402` |
| E13 | Internal links, Tier flow | CSV matrix | From, one column per target tier, Total | `features/internal-links/flow/flow-tab.tsx:86` |
| E14 | Pages overview (Internal links, Overview) | CSV | Card, Row, Count | `internal-links/pages-page/overview-tab.tsx:62`, `lib/pages/overview-csv.ts` |
| E15 | Chart menus on cards (PNG and CSV) | CSV of one chart | per chart, from `chartCsv` | `components/app/chart/chart-menu.tsx:58`, `lib/charts/chart-csv.ts`; used by Fan-out, Site footprint and AI visibility cards |

### 2.2 Server-side files (the API builds the CSV, the browser saves it)

The API writes the CSV with `format=csv` (`api/internal_links/csv_export.py`, cap `EXPORT_ROWS_MAX` = 100,000 rows,
formula-looking cells are prefixed with an apostrophe). The browser downloads it with `downloadApiFile`
(`lib/api/download.ts`). Headers are the API's raw words (`status_code`, `in_sitemap`), not catalog text.

| # | Page and control | Columns (API) | Code |
|---|---|---|---|
| E16 | Internal links, Pages tab | url, path, title, tier, status_code, indexable, click_depth, linking_pages, linking_pages_all, outlinks, in_sitemap, top_anchor, flags; for the issue worklist also Found address, Found status, Found count, Found reason, Clicks | `pages/pages-tab.tsx:276`, `backend/.../reads.py:472` |
| E17 | Internal links, Links tab (links and lost links) | source_url, source_tier, target_url, target_tier, anchor, placement, scope, rel, target_status, target_indexable, occurrences | `links/links-tab.tsx:136,253`, `reads.py:495` |
| E18 | Internal links, Opportunities (and Planned fixes) | Source URL, Target URL, Anchor, Context, Status | `opportunities/opportunities-tab.tsx:126`, `planned-fixes.ts`, `opportunities.py:33` |
| E19 | Internal links, Changes | **read first** (`change_routes.py`) | `changes/changes-tab.tsx:62` |
| E20 | Issues list and Issue pages | Tab, Category, Check, Severity, Found by, State, Pages, Clicks (list); Issue pages: **read first** | `issues/issues-screen.tsx:201`, `check-view.tsx:143`, `backend/.../issues/routes.py:29` |

### 2.3 The design preview

`apps/web/design-preview/` has Export controls on Keywords (`kw-grouped.js:519`, `kw-grouped-menus.js:213`),
Prompts (a toast only, `prompts.js:845`), Internal links (`il.js`, `il-pages.js:1013`, `il-drawer.js:247`), Page search
(`perf.js`, `perf-detail.js`), Issues (`issues.js`), Cannibalization (`canni.js:164`), Citations (`cit.js:194`), Site
footprint (`fp.js:187`) and Fan-out (`fo.js:248`). Most write a mock CSV or show a toast. Under the owner's rule that the
preview mirrors the app, each gets the same menu item (section 8, phase 6).

### 2.4 Findings from the inventory

- There are **two workbook builders already** (E1 and E2), and they do not share code or style. E2 has no KPIs, fonts or
  number formats. They merge into the shared module.
- The AI visibility CSV is one long table. In a workbook it becomes a Numbers sheet plus one sheet per card, which fits
  the owner's shape without a new data model.
- Only E1 is fully typed. Everything else hands over `header` and `rows` with no column kinds, so the module needs a
  fallback that infers kinds (section 6.3). That makes a styled workbook possible for every export in phase 1.

## 3. What the existing code does, and what it lacks

`lib/export/export-file.ts` (291 lines) and `export-colors.ts` (56 lines). I built it in a scratch folder with
sample data and read the result: it opens as a valid one sheet workbook of about 4.5 KB.

**Does:** loads `write-excel-file/universal` on first use; title row (18 pt bold), context line (10 pt grey), four KPI
tiles (label, then a 20 pt bold number on a light cobalt tile, tile widths balanced by `tileSpans`); header row in ink
fill with light text; body 11 pt Calibri, 20 pt rows, every second row striped, a thin line under the last row;
number formats per column kind; rank cells colored by the top 3 / 10 / 20; frozen rows through the header and the first
column; gridlines off; landscape; colors resolved from the design tokens once per export in the light theme
(`readWorkbookColors`).

**Lacks for the owner's shape:**

| Gap | Why it matters |
|---|---|
| One sheet only | Groups as worksheets need `write-excel-file`'s multiple sheet form |
| Column kinds are Keywords only (`keyword`, `rank`, `cpc`, ...) | Other pages need percent, date, delta, tag, list |
| Exactly four KPI tiles | Pages need 2 to 6 tiles, some with a change line |
| No percent, date or datetime cells | Prompts store percent as 0 to 100 text-like numbers; dates are strings. Real types sort and filter right in Excel |
| URL is plain colored text | No clickable link (see 6.5) |
| No filter buttons on the header | Excel users expect them (see 6.5) |
| No notes sheet | Scope, filters and "empty means unknown" live nowhere in the file |
| Strings are passed through `safeText` by each caller | Easy to forget; belongs in the module |
| Header words, sheet name and file name are built in each page | Should be one pattern |
| No test of the styling, only of tile spans and colors | See section 7 |

## 4. Workbook style guide

One guide, applied by the module. Colors come from the light theme tokens in `src/styles/tokens.css` through
`readWorkbookColors` (extended below). A workbook has no stylesheet and opens on white, so the dark theme is never used.

### 4.1 Type

Calibri throughout (Geist is not installed on a person's machine; Excel, and LibreOffice through its Carlito
substitute, both have Calibri). Title 18 pt bold. Context line 10 pt. KPI label 10 pt, KPI value 20 pt bold. Header 10.5 pt
bold. Body 11 pt. URLs and secondary text 10 pt.

### 4.2 Colors (token to workbook role)

| Role | Token | Light value |
|---|---|---|
| Text, header fill | `--foreground` | #14171C |
| Secondary text (context line, KPI labels, notes) | `--foreground-secondary` | #3F4550 |
| Header text | `--foreground-inverse` | #FAFAFB |
| Accent text (KPI values, URLs, top 10 ranks) | `--primary-text` | #175AD0 |
| KPI tile fill, accent tint | `--primary-subtle` | #EAF1FE |
| Zebra stripe, group header band | `--surface-subtle` | #F7F8FA |
| Line under last row, band edges | `--border` | #E3E6EA |
| Sheet (gap between tiles) | `--surface` | #FEFEFF |
| Good (top 3, "Cited", positive change) | `--positive-text` on `--positive-subtle` | #197A43 on #E3F5EA |
| Caution (top 20, "Capped") | `--warning-text` on `--warning-subtle` | |
| Bad (negative change, "Not cited", failed) | `--negative-text` on `--negative-subtle` | #C8322B on a pale tint |
| Series (engine band, per brand) | `--chart-1` to `--chart-6` | #1E65E3 ... #B84379 |

`WorkbookColors` gains `negative`, `negativeSubtle` and the six `chart` colors. Color only where it means something,
as in the app: no decorative fills.

### 4.3 Sheet layout

Rows, top to bottom, all in the frozen block except the body:

| Row | Content | Height (pt) |
|---|---|---|
| 1 | Sheet title (the sheet's name in words), spanning the table | 30 |
| 2 | Context line: location, device, filters, window, exported at (UTC), joined with ` | ` | 18 |
| 3 | Gap | 6 |
| 4 to 5 | KPI tiles: label row, value row. 2 to 6 tiles, balanced across the table width by `tileSpans`. Optional third line for a change ("+3 vs previous") in positive or negative text | 15, 28 |
| 6 | Gap | 8 |
| 7 | Optional group band over the header (for example an engine name over its three columns), `--surface-subtle` fill, bold | 20 |
| 8 | Header row, ink fill | 26 |
| 9 on | Body, 20 pt rows, zebra | 20 |

Frozen: every row through the header, and the first column. A sheet with more than 14 frozen rows would swallow a small
screen, so a sheet with a band and 6 tiles drops the gap rows and stays at 10 or fewer. Gridlines off. Landscape. Zoom 100.

### 4.4 Column kinds, formats and alignment

| Kind | Cell type | Format | Align | Notes |
|---|---|---|---|---|
| `title` | text | | left, indent 1 | Bold. The row label (keyword, prompt, page) |
| `text` | text | | left, indent 1 | |
| `url` | text | | left, indent 1 | 10 pt, accent color, width 30 to 46 |
| `list` | text | | left, wrap | Items joined with `; ` as the CSV does |
| `tag` | text | | center | Fill by meaning: good, caution, bad, none. Tag text is the same word the table shows |
| `integer` | number | `#,##0` | right | Counts, volume, clicks, impressions |
| `decimal` | number | `#,##0.0` | right | Position `0.0`, points |
| `percent` | number | `0.0%` | right | Stored as a fraction (0.254), so Excel sums and sorts it. The CSV keeps its 0 to 100 figure; the header says `%` in both |
| `currency` | number | `[$$-409]#,##0.00` | right | CPC |
| `delta` | number | `+#,##0.0;-#,##0.0;0.0` | right | Positive text green, negative red, zero plain. For rank change a lower rank is better: the page's own sign rule is used |
| `rank` | number or text | `0` | center | Top 3 good, top 10 accent, top 20 caution, as now. `>100` stays text, as the CSV has it |
| `score` | number | `0` | center | Difficulty, priority |
| `date` | date | `yyyy-mm-dd` | center | A real date, not text |
| `datetime` | date | `yyyy-mm-dd hh:mm` | center | UTC. The header says `(UTC)` |

### 4.5 Widths

Fixed widths per kind (integer 15, percent 12, rank 12, date 14, datetime 20, tag 14, score 10). `title`, `text`,
`url` and `list` are sized from the longest value, between a minimum and a maximum (title 26 to 46, url 30 to 46, text
14 to 40, list 18 to 30), and never narrower than the header plus 3.

### 4.6 Names

- **Sheet names**: at most 31 characters, none of `: \ / ? * [ ]`, no leading or trailing apostrophe, unique ignoring
  case. The module cuts and de-duplicates (`Core`, `Core 2`). Names are catalog words, not ids.
- **File names**: `<subject>-<scope>-<yyyy-mm-dd>.xlsx` in UTC, lower case, hyphens, the CSV's name with a different
  extension. One helper, `exportFileName(subject, parts, now, format)`.
- **Order of sheets**: the page's own order (the "All" sheet first, then groups in table order), and a last sheet `About`.

### 4.7 The About sheet

A small last sheet: what was exported, the project, location, window, filters, the time, how many rows each sheet has,
and the standing notes ("An empty cell means unknown, not zero", "Percent columns are percentages", "Rows capped at N"
when a cap applied). It carries the notes the AI visibility CSV already carries (`unknownIsEmpty`, `pooledCounts`).
Every sentence is a catalog string (`messages/en.json`, namespace `export`) and respects the glossary.

### 4.8 Safety

Every text cell goes through `safeText` inside the module (formula injection), including header words that carry a
project or competitor name. A value that starts with `=`, `+`, `-` or `@` is written as text with the apostrophe prefix.
The module writes no formula cells (D3); links are real hyperlinks (7.4).

## 5. Per page workbook design

Common to every sheet: title, context line, KPI tiles, header, body, as in 4.3. "KPIs" below are the page's own
figures. Counts are of the exported rows.

### 5.1 Keywords (worked example in full, section 5.1.1)

| Sheet | Rows | KPIs | Columns |
|---|---|---|---|
| `All keywords` | every keyword of the filter, device shown | Keywords, Top 3, Top 10, Top 20 (the strip) | see 5.1.1 |
| One per top level group (`Core`, `SOC`, ...) | the keywords of that group | the same four, for the group | same, with `Groups` replaced by `Subgroup` |
| `About` | | | scope notes |

Group sheets are capped at 25. A keyword in two groups is on both sheets. Groups beyond 25 stay in `All keywords` only,
and the About sheet says so.

#### 5.1.1 The Keywords workbook in full

Example: project Eventus, location India, Desktop, no filters, exported 2026-12-05.

**Sheet 1, `All keywords`**

| Row | Content |
|---|---|
| 1 | `Keywords` (18 pt bold) |
| 2 | `Location: India | Devices: Desktop | Filters: none | Exported: 2026-12-05 08:12 UTC` |
| 4 | tile labels: `Keywords` · `In top 3` · `In top 10` · `In top 20` |
| 5 | tile values: `3` · `1` · `1` · `2` (cobalt on `--primary-subtle`) |
| 7 | header row, ink fill |
| 8 on | one row per keyword |

Columns:

| # | Header | Kind | Format | Width | Notes |
|---|---|---|---|---|---|
| A | Keyword | `title` | text, bold | 26 to 46 | frozen column |
| B | Rank (Desktop) | `rank` | `0`, colors by top 3 / 10 / 20 | 14 | `>100` as text when beyond depth, empty when never checked |
| C | URL | `url` | text, 10 pt accent | 30 to 46 | the ranking address |
| D | Volume | `integer` | `#,##0` | 15 | empty when unknown |
| E | Clicks | `integer` | `#,##0` | 20 | Search Console, empty when not connected |
| F | Impressions | `integer` | `#,##0` | 24 | |
| G | Difficulty | `score` | `0` | 11 | 0 to 100 |
| H | CPC | `currency` | `[$$-409]#,##0.00` | 12 | |
| I | Intent | `text` | | 16 | catalog word (Commercial) |
| J | Priority | `score` | `0` | 10 | |
| K | Groups | `list` | | 18 to 30 | `Core; SOC` |
| L | Checked (UTC) | `datetime` | `yyyy-mm-dd hh:mm` | 20 | was text `2026-12-04 08:10 UTC`; becomes a real date |

Sample body rows:

| Keyword | Rank (Desktop) | URL | Volume | Clicks | Impressions | Difficulty | CPC | Intent | Priority | Groups | Checked (UTC) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| soc as a service | 2 (green) | https://eventussecurity.com/soc | 1,900 | 41 | 1,203 | 42 | $6.10 | Commercial | 3 | Core; SOC | 2026-12-04 08:10 |
| managed siem | 14 (amber) | https://eventussecurity.com/siem | 880 | 9 | 402 | 55 | $8.20 | Commercial | 2 | | 2026-12-04 08:10 |
| what is mdr | >100 | | | | | | | | 1 | | |

**Sheet 2 to n**, one per group, same layout; the KPI tiles count only that group's keywords.
**Last sheet, `About`**: Project, Location, Devices, Filters, Exported at, rows per sheet, the notes of 4.7.

What changes from today's Keywords file: more than one sheet, `Checked` becomes a date, the module adds the About sheet,
and the code that does the styling moves to the shared module. The look of sheet 1 stays as it is now.

### 5.2 Prompts (E2, E3, E4)

| Sheet | Rows | KPIs | Columns |
|---|---|---|---|
| `All prompts` | prompts in scope after filters | Prompts, Mention rate, Citation rate, Answers (the strip) | Prompt `title`, Topics `list`, Country `text`, Branded `tag` (Yes/No), Mention rate `percent`, Mention answers `integer`, Citation rate `percent`, Citation answers `integer`; then per engine under a group band: Mentioned `integer`, Cited `integer`, Answers `integer` |
| One per group (topic) | prompts of that group | the same, for the group | same |
| `About` | | | window, engines, notes |

The engine band uses the series color of the engine as a 3 pt top border on its band cell. The bulk selection (E3) and the
Groups tab prompts (E4) produce the same sheets with the selected rows only and one sheet (no group sheets). Rates
are stored as fractions. An engine with no rate leaves its cells empty, never 0.

### 5.3 Groups by platform (E5)

One sheet per rate metric the view offers (`mention`, `citation`, `sov`), named with the catalog word for the metric.
KPIs: Groups, Prompts. Columns: Group `title`, Prompts `integer`; per engine under a
band: Rate `percent`, Counted `integer`, Answers `integer`; Gap `decimal` (points), Best platform `text`, Platforms with a
rate `integer`; per engine Change `delta` (points) only when a comparison exists. Share of voice has no counted answers, so that
cell stays empty, as in the CSV. There is no derived tile: the gap is a column, so Excel can sort by it.

### 5.4 Citations (E6, E7)

Both tabs go in every workbook, whichever tab is open.

| Sheet | KPIs | Columns |
|---|---|---|
| `Cited pages` | Pages cited, Your site, Competitors, Third parties (counts of pages by domain type) | URL `url`, Title `text`, Domain type `tag`, Brand `text`, Citations `integer`, Previous `integer`, Change `delta` (computed: Citations minus Previous), Prompts `integer`, Top prompt `text`, Last cited `date`; per engine Citations `integer` under a band |
| `Gaps` | Prompts, Lost to a competitor, Cited on your site | Prompt `title`, Group `text`, per brand under a band (yours first, then each competitor): State `tag` (Cited good, Not cited bad), Cited `integer`; Lost on `list`, Lost to `list` |
| `About` | | selected competitors, engines, window |

`Change` is the one added column in this design; it is Citations minus Previous, two figures the row already shows.

### 5.5 Cannibalization (E8)

Sheets: `Keywords` and `Pages`, both in every workbook (today only the view in view). KPIs for `Keywords`: Keywords in
conflict, Pages involved, Impressions, Clicks (sums over the rows, empty-aware). Columns for `Keywords`: Keyword `title`,
Location `text`, Pages `integer`, Pages list `list` (wrap, `A /path; B /path`), Impressions `integer`, Clicks `integer`,
Position `decimal` (`0.0`), Ranking page `text`. The `Pages` sheet columns are **read first** (`cann-model.ts`, the
page view's builder). The truncation note ("the page read N of M") becomes a line on the About sheet and a cap flag on the
sheet title row.

### 5.6 Site footprint (E9)

Three sheets in every workbook, one per tab, replacing the single tab file.

| Sheet | KPIs | Columns |
|---|---|---|
| `Pages` | Pages, Answers, Volume (sum of known) | Page `url`, Title `text`, Domain `text`, Answers `integer`, Volume `integer`, First seen `date`, Last seen `date`, Platforms `list` |
| `Prompts` | Prompts, Pages cited, Citations | Prompt `title`, Platform `tag`, Volume `integer`, Pages cited `integer`, Citations `integer`, First seen `date`, Last seen `date`, Fan-out `list` (items joined with ` | `, as now) |
| `Competition` | Competitors, Answers | Competitor `title`, Type `tag`, Answers `integer`, Volume `integer` |

The 5,000 row cap per sheet stays and is stated in the About sheet and the context line when it applies. A volume the
page shows as "Not known" is an empty cell and the volume tile says "of known" in its hint line.

### 5.7 AI visibility Overview (E10)

Sheets: `Numbers` (the existing long table: it is data, so it gets the typed columns below), then one sheet for each card
that registered a block, in id order, named with the card title (blocks gain a `title`), then `About` with the two required
notes and the "N blocks were still loading" note. KPIs on `Numbers`: the headline figures of the strip (mention rate,
citation rate, prompts in scope, with their change when compared), taken from the same aggregates the strip reads. Each
card sheet has no KPI tiles unless its block supplies them.

`Numbers` columns: block, project, number, engine as `text`; value `decimal`; unit `text`; numerator, denominator,
n_observations, prompts `integer`; status `tag`; window_from, window_to, compare_from, compare_to `date`; country, topic
`text`; branded `tag`; method `text`; is_estimate `tag`. The header row keeps the machine words of the CSV, because they are a data contract.

### 5.8 Page search Monitoring (E11)

One sheet, `Tracked pages`. KPIs: Pages, Clicks, Impressions, Pages needing attention (health verdict that is not good).
Columns: Page `url`, Tier `text`, Health `tag` (good, caution, bad by verdict), then pairs under bands `Clicks`,
`Impressions`, `CTR`, `Position`, `Queries`, each with Now and Before: `integer`, `integer`, `percent`, `decimal`, `integer`
(Queries can read `50+`, kept as text). Change columns `delta` are not added (the pairs are enough). Cannibalization
columns (four `integer`) only when the page draws them.

### 5.9 Internal links

The Internal links page exports "this tab", each with its own server filters, so each gets one sheet.

| Export | Sheet name | KPIs | Columns and kinds |
|---|---|---|---|
| E12 Map | `Map` | Pages on map, Linked, Unlinked, Sitewide | Page `url`, Title `text`, Tier `text`, Links in `integer`, Links out `integer`, On map `tag`, Sitewide from `integer` |
| E13 Tier flow | `Tier flow` | Total links | matrix: From `title`, one `integer` per target tier with a heat fill from the sequential tokens (`--seq-*`), Total `integer` |
| E14 Overview | one sheet per card (`Status`, `Funnel`, `Sections`, `Tiers`, `Depth`, `Sitemap`) | the card's own headline when it has one | Row `text`, Count `integer`. The three column CSV becomes six small sheets |
| E16 Pages | `Pages` | Pages, Indexable, Not indexable, In sitemap | url `url`, path `text`, title `text`, tier `text`, status_code `score`, indexable `tag`, click_depth `integer`, linking_pages `integer`, linking_pages_all `integer`, outlinks `integer`, in_sitemap `tag`, top_anchor `text`, flags `list` |
| E17 Links | `Links` | Links, Distinct sources, Distinct targets | source_url `url`, source_tier `text`, target_url `url`, target_tier `text`, anchor `text`, placement `text`, scope `text`, rel `text`, target_status `score`, target_indexable `tag`, occurrences `integer` |
| E18 Opportunities, Planned fixes | `Opportunities` | Opportunities, Accepted, Open | Source URL `url`, Target URL `url`, Anchor `text`, Context `text` (wrap, max 60 wide), Status `tag` |
| E19 Changes | `Changes` | **read first** | **read first** |
| E20 Issues | `Issues` | Checks, Failing, Pages affected, Clicks at risk | Tab, Category, Check `text`, Severity `tag`, Found by `text`, State `tag`, Pages `integer`, Clicks `integer` |

For the server lists the KPIs are computed from the downloaded rows by the client. The headers are the API's raw words;
the sheet shows catalog words by mapping the known keys (`url` to "Address"), and an unmapped key shows as it is.
Because the file is the API's CSV text, every cell arrives as a string, so the column spec turns `true`/`false`, integers
and decimals back into booleans and numbers by header key before the workbook is built (section 6.4).

### 5.10 Chart menus (E15)

Not changed in phases 1 to 5. A card's "CSV" stays. In phase 7 the chart menu gains "Excel" for one chart: one sheet,
title, no KPIs, typed columns where `chartCsv` knows them (otherwise inferred). Whole page workbooks cover most uses.

## 6. The shared module

Lives in `apps/web/src/lib/export/`, beside the present files, which it replaces. Pure TypeScript, no React, so the
preview can run it (it transpiles `src/lib` sets with `design-preview/core-modules.mjs`).

### 6.1 Files

| File | Holds |
|---|---|
| `workbook-types.ts` | the types below |
| `column-kinds.ts` | per kind: type, format, alignment, width rule, color rule (table 4.4 and 4.5) |
| `workbook-colors.ts` | `readWorkbookColors` (was `export-colors.ts`, extended) |
| `build-workbook.ts` | `buildWorkbook`, `tileSpans`, layout rows, sheet names |
| `infer-columns.ts` | the fallback that gives a plain `CsvTable` typed columns |
| `sheet-names.ts` | `sheetName`, `uniqueSheetNames` |
| `export-file-name.ts` | `exportFileName` |
| `use-export.tsx` | `useExport` and `ExportMenu` (React) |

### 6.2 API

```ts
export type ExportValue = string | number | Date | null;

export type ColumnKind =
  | 'title' | 'text' | 'url' | 'list' | 'tag'
  | 'integer' | 'decimal' | 'percent' | 'currency' | 'delta'
  | 'rank' | 'score' | 'date' | 'datetime';

export interface ExportColumn { header: string; kind: ColumnKind }
export interface ExportKpi { label: string; value: number | null; kind?: 'integer' | 'decimal' | 'percent' }
export interface ExportSheet {
  name: string;                       // cut and de-duplicated by the module
  title?: string;                     // defaults to name
  kpis?: readonly ExportKpi[];        // 0 to 6
  columns: readonly ExportColumn[];
  rows: readonly (readonly ExportValue[])[];   // the module keeps the first 25,000
}
export type ContextLine = readonly [label: string, value: string];
export interface ExportWords {        // catalog namespace `exports`, through useExportWords()
  about: string; sheet: string; rows: string;
  notes: readonly string[];
  capped: (shown: number, total: number) => string;
}
export interface ExportBook { context: readonly ContextLine[]; sheets: readonly ExportSheet[]; words: ExportWords }

export function buildWorkbook(book: ExportBook, colors: WorkbookColors): Promise<Blob>;
export function buildCsv(sheet: ExportSheet): Blob;                 // percent as 0 to 100, dates as text
export function inferColumns(table: CsvTable): ExportColumn[];
export function sheetFromTable(name: string, table: CsvTable, kpis?: readonly ExportKpi[]): ExportSheet;
export function exportFileName(subject: string, format: ExportFormat, now: Date): string;
```

This is the API as built in phase 1. Still to add, in the phase that first needs each: `band` on a column (phase 2),
`tone` on a column for tags (phase 2), `hint` and `change` on a tile (phase 4).

`buildWorkbook` lazy loads the writer, resolves nothing from the DOM (the caller passes colors from `readWorkbookColors()`),
and throws a typed `ExportError` (`no-sheets`, `too-many-sheets`). A sheet past the row cap is cut, not refused.
Every text value goes through `safeText` inside the module.

### 6.3 Inference fallback

`inferColumns` gives a column a kind from its values: all numbers and every one an integer is `integer`; numbers with
fractions `decimal`; ISO dates `date`; `http` strings `url`; the rest `text`. It exists so every present `CsvTable`
(chart menus, AI visibility blocks, the server CSVs) can be a styled sheet before its builder is typed. Typed columns replace
it page by page. It never guesses `percent` or `tag`; those must be declared.

### 6.4 Server CSV to sheet

`parseCsv` (`lib/csv/csv.ts`) reads the downloaded blob. A per page `ColumnSpec` (key, header word, kind) converts each
string to its type and drops the leading apostrophe `neutral()` added. The spec lives beside the page code, so the CSV
column order is a contract tested against the backend header tuple (a unit test imports the spec and asserts it matches
`openapi/v1.json` or the header constants copied into a fixture).

### 6.5 Limits of the library, and what to do

`write-excel-file` 4.1.1 (read in `node_modules/.pnpm`):

| Feature | Supported | Plan |
|---|---|---|
| Several sheets | yes (`[{ data, sheet, columns, ... }]`) | used |
| Merged cells, borders, fills, fonts, frozen rows and columns, gridlines off, zoom, orientation | yes | used |
| Dates with a format, formulas, conditional formatting | yes | dates used; formulas see D3; conditional formatting not needed |
| Clickable hyperlinks as a cell option | not in the readme | Real hyperlinks through a `Feature` (7.4) |
| Header filter buttons (auto filter) | not in the readme | `<autoFilter>` through the same `Feature` (7.4) |
| Data validation, images | third party packages | not needed |

The spike settled both (7.4).

## 7. Limits and testing

### 7.1 Where the file is built

**In the browser, for every export.** Reasons: the writer is already a dependency and loads on first use; the figures on
screen are the figures in the file (no second read path, no second place for tenant rules to go wrong); colors come from
the tokens; no new backend dependency (`backend/pyproject.toml` has no spreadsheet library); there is no new
server surface to secure, and a server writer would also need a backend release.

Server side generation stays an option only for lists above the row cap, if the owner wants Excel there. It would add
`XlsxWriter` in constant memory mode and duplicate the style guide in Python; not recommended now.

### 7.2 Size

Excel's own limits are 1,048,576 rows and 16,384 columns per sheet, and a sheet name of 31 characters. The practical
limit is browser memory: the writer builds the sheet in memory and each styled cell is an object. I have not measured it;
the phase 0 spike builds 10,000, 25,000, 50,000 and 100,000 row sheets of 13 columns and records time, peak memory and file
size on the owner's Mac and a modest laptop. Until measured, the proposed caps are:

| Limit | Value | Behavior past it |
|---|---|---|
| Rows per sheet in a workbook | 25,000 (to be set by the spike) | The sheet holds the first rows in the page's order, the title row and About say "first 25,000 of N", and CSV stays complete |
| Sheets in a workbook | 30 (31 with About) | Extra group sheets are left out, said on About |
| Existing caps | Site footprint 5,000 rows, API 100,000 rows | unchanged |

Large workbooks build while the menu item shows its busy state (`exporting`) and build the sheet rows in chunks that
yield to the browser, so the page does not freeze. A failure shows the existing "The export did not finish" toast.

### 7.3 Testing

- **Unit (Vitest, one worker, per changed file):** `buildWorkbook` returns a Blob that unzips; read the XML back
  (the writer's own tests do this; `export-file.test.ts` already shows the pattern) and assert, per kind: the number
  format string, alignment, frozen rows count, sheet names (cut, de-duplicated, forbidden characters), KPI tile count and
  spans, formula-looking text is prefixed, an empty value is an empty cell (never 0), the percent stored as a fraction,
  dates as serial numbers, the About sheet's row counts, the cap note. `inferColumns` gets a table of cases.
- **Per page model tests:** each page's `buildExport` already has tests or gets one: the sheets, the KPI values equal
  the strip's, the columns match this document, and the workbook rows equal the CSV rows (the same rows, different
  writer). One shared test helper asserts "CSV rows equal workbook rows".
- **Contract test for server lists:** the column spec matches the backend header tuples.
- **Visual check:** a script (not part of CI) writes sample workbooks to the scratchpad; the owner opens them. Phase 0
  produces the first one; the Keywords sample in this research is how the existing style was checked.
- **Browser test:** one Playwright run on the main checkout, not in a worktree, picks an Export item and checks a file
  downloads with the `.xlsx` name. Not run in worktrees, per the load rules.
- **Checks per phase:** the web checks in `AGENTS.md` for the files touched (lint, typecheck, targeted tests, format,
  and one build at the end of a phase). The message catalog has a glossary test the new strings must pass.

### 7.4 Spike results (phase 0, 2026-12-05)

Run in Node 24 on the owner's Mac with `write-excel-file` 4.1.1, a styled sheet of 13 columns (text, numbers, a percent, a
date, zebra fills). Node stands in for the browser; no modest laptop and no real browser was measured.

| Rows | Build time | File | Peak memory of the process |
|---|---|---|---|
| 10,000 | 0.5 s | 0.8 MB | 226 MB |
| 25,000 | 1.3 s | 2.1 MB | 384 MB |
| 50,000 | 2.4 s | 4.2 MB | 593 MB |
| 100,000 | 4.6 s | 8.4 MB | 891 MB |

- **Row cap (D8): stays 25,000.** 100,000 rows passes the 5 second test only on this fast machine and takes about 0.9 GB,
  which is too much for a browser tab on a small laptop. Raising the cap waits for a measurement in a browser.
- **Header filter buttons (D2): ship.** A `Feature` that adds `<autoFilter ref="..."/>` after `</sheetData>` gives a
  well formed file; LibreOffice reads the filter and keeps it on a round trip.
- **Clickable links (D2): ship as real hyperlinks, not `HYPERLINK` formulas.** The same `Feature` adds a `<hyperlinks>`
  element before `<pageMargins>` and one external relationship per link in the sheet's `.rels` file. The cell keeps its
  plain text, so a previewer that does not calculate still shows the address. LibreOffice reads the links and keeps them.
  Excel allows 65,530 links on a sheet; the module links the first 65,530 and leaves the rest as text.
- **Excel (checked by script after phase 1):** Excel for Mac opens the phase 1 Keywords file with no repair prompt and
  reports 2 sheets, the filter on, 2 links (one with a `#` fragment, one with non-ASCII characters) and the right date.
- **Not checked:** Numbers and Google Sheets, and how the file looks in Excel (the script read values, not pixels).
- **Known limit:** the zebra fill is written per row, so a sort done in Excel moves the stripes with the rows.

## 8. Phased build plan

| Phase | Work | Pages | Result |
|---|---|---|---|
| 0. Spike (half a day) | Build the sample workbooks with 10k to 100k rows; try `HYPERLINK` cells and an auto filter feature; open in Excel, Numbers, LibreOffice, Google Sheets | none | Settles D2 and the row cap (D8) |
| 1. Shared module | `lib/export/` per section 6, tests, `useExport` and `ExportMenu`; move E1 onto it without a visible change; merge E2's builder into it | Keywords (E1), Prompts (E2) | One builder, one style guide, both existing workbooks on it |
| 2. Prompts family | Group sheets, engine bands, About sheet; E3, E4, E5 get Excel | Prompts, Groups, Groups by platform | Owner's shape on Prompts |
| 3. Keywords groups | Group sheets, `Checked` as a date, About | Keywords | Owner's shape on Keywords |
| 4. Multi tab pages | Citations (E6, E7), Site footprint (E9), Cannibalization (E8), Page search (E11) | 4 pages | Two to three sheets each |
| 5. AI visibility | Add `title` and optional `kpis` to `ExportBlock`; Numbers sheet plus card sheets; inference fallback for cards not yet typed (E10) | AI visibility | One sheet per card |
| 6. Internal links and Issues | Client parse of server CSV with column specs (E12 to E14, E16 to E20); row cap fallback | Internal links, Issues | Styled workbook for every list |
| 7. Preview and chart menus | Add the "Excel workbook" item to each preview Export. `core-modules.mjs` gets an `export` set, `vendor.mjs` copies the writer's browser bundle; chart menu gains Excel (E15) | Preview, chart menus | Preview mirrors the app |

Progress, 2026-12-05: phases 0 and 1 are done on the branch `claude/youthful-khorana-5d0780`. Phase 1 as built
differs from the table in four ways. `Last checked` on Keywords is already a real date, and Keywords already gets the
About sheet, filter buttons and links. Prompts has the shared style through `sheetFromTable` (kinds inferred, rates
still 0 to 100 until phase 2 types them). The shared `ExportMenu` and `useExport` are not built: the two pages keep
their own menus until a third page needs one. Bands, tag tones and the change line of a tile wait for the phase that
first uses them (2 and 4).

Progress, 2026-12-05, second pass: every page with an Export now offers "Excel workbook". How each was built, and the
decisions taken on the way:

| Page | Workbook | Decision |
|---|---|---|
| Keywords | The whole list, then a sheet for each top level group (25 at most) | Groups in the order they first appear in the list |
| Prompts | One sheet, rates as percents, the period above the table | Group sheets, engine bands, the bulk selection and Groups by platform are not done; the menu words stay "Export CSV" and "Export XLSX" because the items sit in the More menu |
| Cannibalization | The keyword table with Keywords, Impressions and Clicks above it | Only the keyword view registers a table, so there is one sheet |
| Citations | Cited pages and Gap analysis as two sheets, whichever tab is open | Gap analysis is left out when no competitor is chosen; its rows are in the table's order once the tab has been shown |
| Site footprint | Pages, Prompts and Competition as three sheets | Each list is read whole, 5,000 rows at most, with the search and sort of its own tab only |
| AI visibility | Numbers, then a sheet for each card that is ready | A card's sheet is named by its title; the notes of the CSV are on the About sheet |
| Monitoring | The table with Pages, Clicks and Impressions above it | CTR is a percent |
| Internal links, Pages, Issues | The tab's table, made from the CSV the page already writes (`lib/export/csv-workbook.ts`) | Kinds are read from the values and the headers stay the API's words; the sheet is named from the file; typed column specs (section 6.4) are not written |
| Competitors, Reports | None | They have no Export, only Add |

Not done: the design preview (phase 7), the Issue pages button of one check, Planned fixes, the chart menus, bands,
tag colors, and the change line of a tile.

Progress, 2026-12-05, third pass:

- **Prompts is finished.** The workbook of the view has every prompt, then a sheet for each group (25 at most), with
  each engine's name over its three counts. A selection, and the prompts of chosen groups, save as a workbook of one
  sheet ("Export Excel workbook" beside "Export CSV"). Groups by platform has one Export menu with both formats; its
  sheet holds the metric on screen, the rates as percents, the gap in points and each change colored by its sign.
- **A column can carry a band** (`band` on `ExportColumn`): the row over the header that names a run of columns.
- **The design preview** offers "Excel workbook" first in every Export menu (Keywords, Cannibalization, Citations, Site
  footprint, Internal links, Pages, Issues, AI visibility). Only Keywords writes a file there; the others say the
  export is built in the app, as their CSV items do.
- **AI visibility**: a card that gives no title has its sheet named from its id ("Outcome mix" from `outcome-mix`),
  because most cards register through `useCardExport`, which has no title. "Excel workbook" is now first in its menu.
- **Checked in a browser, mock mode (Fynix):** the Keywords workbook (5 sheets) and the AI visibility workbook
  (9 sheets) were downloaded from the app and opened by Excel for Mac with no repair prompt, the filter on. Numbers did
  not answer the script, so Numbers is not checked.

Still not done: the Issue pages button of one check, Planned fixes, the chart menus, tag colors, the change line of a
tile, and typed column specs for the Internal links lists.

Each phase lands on `develop` through a short-lived branch, with its preview change in the same phase except phase 7,
which is the preview parity sweep. Phase 1 is the only one with risk to a working feature (Keywords). It ships behind the
same menu item (no new control) and the Keywords tests must pass unchanged. A release goes out only when the owner says so.

Order rationale: Keywords and Prompts already have workbooks, so phase 1 is a refactor with a visible baseline; phases 2
and 3 deliver the shape the owner asked for on the two biggest pages; Internal links is last because it is the only one
that needs the server CSV parser and a row cap.

## 9. Decisions

The owner delegated these on 2026-12-05. They are settled unless the phase 0 spike contradicts one, in which case the
fallback given here applies without another round.

| # | Decision | Why |
|---|---|---|
| D1 | Every workbook is built in the browser. No server writer | One read path, so the file matches the screen; no new backend dependency or release |
| D2 | The spike tries clickable links and header filter buttons, half a day at most. Whatever works in Excel, Numbers, LibreOffice and Google Sheets ships; the rest ships as plain accent text and no filter buttons | Useful, not worth a second library |
| D3 | KPIs are plain numbers, never formulas | A formula shows blank in Quick Look and mail previews, and the file must match the screen |
| D4 | Percent cells are true Excel percents (0.254 shown `25.4%`). The CSV keeps 0 to 100. The header says `%` in both | Sorts, sums and charts right in Excel; CSV readers are not broken |
| D5 | Group sheets for Keywords and Prompts use the top level group only, at most 25 sheets. Deeper levels stay in the Groups column | A workbook with 100 tabs is unusable |
| D6 | The `Change` column on Citations pages stays (a difference of two columns the row shows). The "Largest platform gap" tile is dropped | Rule 3: no tile the screen lacks |
| D7 | Every workbook ends with a short About sheet | The scope and the "empty means unknown" note travel with the file |
| D8 | Row cap of 25,000 per sheet. The spike may raise it, up to 100,000, if a 13 column sheet builds in under 5 seconds on a modest laptop; it may not lower it without telling the owner | A safe start; CSV stays complete past the cap |
| D9 | CSV stays on every Export, unchanged | Tools and scripts read it |
| D10 | Menu words everywhere: "Excel workbook" and "CSV, table only" | One wording; "with summary" goes because every workbook has one |

## 10. Not covered

- Export of the Reports pages and the guest report (not found in the code; **read first** if they have a download).
- Costs, Alerts, Competitors, Traffic and Operations screens: I found no Export in them in `src/features`, apart from the
  chart menus of E15.
- E8's other views, E19 and the Issue pages export: columns not read, marked above.
- The real memory and time of large workbooks: unmeasured until the spike.
