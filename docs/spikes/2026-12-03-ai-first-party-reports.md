# Spike: Search Console and Bing AI reports through an API (WP-78 task 2)

Date: 2026-12-03. Method: official documentation only, read on this date. Nothing was connected and no property was
queried. This feeds the `first-party` route of task 10 and the WP-81 package (owner answer D-6: the tab is built in
full from real data).

## Google Search Console: generative AI performance report

Sources: help article "Generative AI performance report (Search)" (`support.google.com/webmasters/answer/16984139`,
rolled out to all properties on 2026-08-31), the Search Analytics `query` reference
(`developers.google.com/webmaster-tools/v1/searchanalytics/query`), "What are impressions, position, and clicks?"
(`support.google.com/webmasters/answer/7042828`). Read 2026-12-03.

What it holds: AI Overviews and AI Mode, not Search Labs experiments or the Gemini app. Metrics: clicks, impressions
and CTR. Tabs (dimensions): pages, countries, dates, devices. Search type filter: "Web: text-based" and
"Web: multimodal". Data comes from the Web search type.

How it can be read:
- **API: no documented call.** The `type` values are `discover`, `googleNews`, `news`, `image`, `video`, `web` and
  `webMultimodal`; the dimensions are `country`, `device`, `page`, `query`, `searchAppearance`,
  `brandedClassification`, `date`, `hour`; the metrics are clicks, impressions, ctr, position. None names AI
  Overviews or AI Mode, and no AI value of `searchAppearance` is named (that list, answer/7576553, was not read).
  Whether `type=web` rows include AI impressions, or can be split, is not stated. Do not infer AI figures from them.
- **Export: yes, from the product.** An export button downloads the chart and table. The format (CSV or Sheets) and
  the column names are not stated; the usual Performance limits apply (1,000 rows, the time period).
- Field set to expect from an export: date, page, country, device, clicks, impressions, CTR.

Outcome: **available only in the product UI, with an export**. The `first-party` route returns
`not_available_through_api`.

Recheck of the API, 2026-12-03 (owner decision: recheck the API only, no customer upload): **checked 2026-12-03, not
available.** Pages read, none dated on the page unless stated:
- Search Analytics `query` reference: the `type` values are `discover`, `googleNews`, `news`, `image`, `video`, `web`
  and `webMultimodal`; no AI value. The page does not list `searchAppearance` values: "To see a list of available
  values, run a query grouped by "searchAppearance"." That live query needs a connected property and was not run.
- "Get all your data" guide and the API reference index: no AI dimension, filter or endpoint. The index lists
  `searchanalytics.query`, the sitemaps and sites methods and URL Inspection only.
- Search Central blog, 2026-11-16 "Search Analytics API update": it brings branded queries, `webMultimodal` and
  multi value filters to the API: "Today, we're bringing all three capabilities to the Search Analytics API". It does
  not mention AI Overviews, AI Mode or generative AI.
- Search Central blog, 2026-06-03 (generative AI performance reports) and 2026-12-01 (AI query groups, impression
  share): both describe the report in the product and neither mentions the API.
- Help article answer/16984139 and the AI features guide: the report is described as a product report only.
- The API release notes URLs tried (`/webmaster-tools/release-notes`, `/release_notes`, `/v1/revision-history`)
  returned 404, so there is no changelog page I could read. The blog posts above are the only change record found.

Limit: this is absence from the pages above, not proof that no undocumented route exists, and the `searchAppearance`
value list was not queried. Nothing else is planned for Search Console.

## Bing Webmaster Tools: AI Performance

Sources: Bing blog posts of 2026-02-10 (public preview), 2026-06-16 (intents, topics, citation share, compare) and
2026-10-13 (topics portfolio, beta); the `IWebmasterApi` method list (page updated 2023-11-14). Bing's own help page
for the report returned no content and was not read. Read 2026-12-03.

What it shows: total citations (citations displayed as sources in AI answers), average cited pages (unique pages a
day, averaged), page-level citation counts per URL over the range, a visibility timeline, and grounding queries
("a sample of overall citation activity"). Surfaces: Microsoft Copilot, AI summaries in Bing and some partner
integrations. June additions: intents (grounding queries classified, such as informational or commercial), topics
(clusters), citation share (your citations as a share of all citations for the same grounding query; no competitor
domains) and compare (a prior period). October: a topics portfolio tab (topic, topic size, sites cited, queries) with
top opportunity queries, in windows of one to three months.

How it can be read:
- **API: none documented.** The method list has no AI or citation method; the nearest are `GetQueryStats`,
  `GetPageStats`, `GetQueryPageStats`, `GetRankAndTrafficStats` and `GetUrlTrafficInfo`, none documented as covering
  AI citations. The list was last updated in 2023, so absence is not proof.
- **Export: not stated** in any post read.

Outcome: **unknown**, leaning product only. The `first-party` route returns `unknown`. For WP-81, first look at
the report in a real Bing Webmaster account (does it offer an export, does the API list now carry an AI method),
because the public documents do not settle it.

## What the route of task 10 returns

| Source | State | Figures |
|---|---|---|
| Search Console | `not_available_through_api` | none |
| Bing | `unknown` | none |
| any brand other than the own site | `own_site_only` | none |
