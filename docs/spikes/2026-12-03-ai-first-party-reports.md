# Spike: Search Console and Bing AI reports through an API (WP-78 task 2)

Date: 2026-12-03. Method: official documentation only, read on this date. Nothing was connected and no property was
queried. This feeds the `first-party` route of task 10 and the WP-81 package (owner answer D-6: the tab is built in
full from real data).

## Google Search Console

Sources: the Search Analytics `query` reference (`developers.google.com/webmaster-tools/v1/searchanalytics/query`),
the help article "Generative AI performance report (Search)" (`support.google.com/webmasters/answer/16984139`, rolled
out to all properties on 2026-08-31), "What are impressions, position, and clicks?"
(`support.google.com/webmasters/answer/7042828`).

- The report shows clicks, impressions and CTR by page, country, date and device, covers AI Overviews and AI Mode,
  excludes Search Labs experiments and the Gemini app, and has an export button for the chart and table.
- The API `type` values are `discover`, `googleNews`, `news`, `image`, `video`, `web` and `webMultimodal`. The
  dimensions are `country`, `device`, `page`, `query`, `searchAppearance`, `brandedClassification`, `date`, `hour`.
  Neither mentions AI Mode, AI Overviews or generative AI.
- The report's data comes from the Web search type. Whether `type=web` API rows include or can be split by AI features
  is **not stated** anywhere read.

Outcome: **available only in the product UI** (export from the UI), with one open point: no documented API call
isolates it. The `first-party` route returns `not_available_through_api` for Search Console AI figures. Ways forward
for WP-81, for the owner to choose: an export upload by the customer, or a periodic check of whether Google adds a
`searchType` or `searchAppearance` value for it. Do not infer AI figures from the web rows.

## Bing Webmaster Tools

Sources: the API getting-started page and the `IWebmasterApi` method list (pages dated 2019 to 2023).

- Methods found include `GetRankAndTrafficStats`, `GetQueryStats`, `GetPageStats`, `GetPageQueryStats`,
  `GetCrawlStats` and `GetUrlTrafficInfo`. None is about AI Performance, citations, grounding queries or cited pages.
- The pages are old, so their silence is not proof. Bing's help or blog pages for the AI Performance report were not
  read, and no page states whether the report is UI-only.

Outcome: **unknown**. The `first-party` route returns `unknown` for Bing, shown as "Not connected" with no figures.
WP-81 must start with one more read of Bing's own AI Performance help page and the current API method list before any
design.

## What the route of task 10 returns

| Source | State | Figures |
|---|---|---|
| Search Console | `not_available_through_api` | none |
| Bing | `unknown` | none |
| any brand other than the own site | `own_site_only` | none |
