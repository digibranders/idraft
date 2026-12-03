# Spike: DataForSEO LLM Mentions contract and price (WP-78 task 1)

Date: 2026-12-03. Method: the provider's public documentation and pricing page, read on this date, plus the captured
read of 2026-12-02 in `apps/web/design-preview/fp-raw.js` (a derived shape, not the raw responses). No live call was
made and nothing was spent. Fixtures under `backend/tests/fixtures/dataforseo/llm_mentions/` are therefore
**synthesised from the documented schema and filled with the captured numbers**; they are not recorded responses. The
first real read must be compared with them (see "Unconfirmed").

## Finding: the endpoints the plan names are the current ones

The older paths (`search/live`, `aggregated_metrics/live`, `cross_aggregated_metrics/live`, `top_domains/live`,
`top_pages/live`) are marked legacy on the docs site; the plan's names are their replacements. Everything is
`POST https://api.dataforseo.com/v3/ai_optimization/llm_mentions/<name>/live`, one task per call.

## Price

$0.10 per task plus $0.001 per row returned, live mode only (pricing page table and FAQ: "billed for setting a task
and for each row in the response"). A row is one object for a domain or keyword mention. The page header also says
"from $1.10 per 1M rows", which disagrees with the table ($1,100 per 1M rows); the table and the FAQ example agree and
are used. `locations_and_languages` is free. Limits: 30 simultaneous requests, up to 120 seconds per call.

## Endpoints the read uses

| Endpoint | Used for | Request fields we send | Paging and cap | Fields the parser reads |
|---|---|---|---|---|
| `search_mentions` | answers citing the site, per platform | `target: [{domain, search_scope: "sources", include_subdomains: true}]`, `platform`, `location_code`, `language_code`, `limit`, `order_by: ["ai_search_volume,desc"]` | `limit` max 1,000 (D-5 default 300); `offset` or `search_after_token` | `total_count`, `items_count`, `items[]`: `platform`, `question`, `answer`, `sources[]` (`url`, `title`, `domain`, `rank`), `ai_search_volume`, `first_response_at`, `last_response_at`, `fan_out_queries` |
| `target_metrics` | totals per platform | `target` as above, `platform`, `location_code`, `language_code` | no paging | `aggregated_metrics.total.mentions`, `.ai_search_volume`, nothing else (`sources_domain` is capped at 10 entries by `internal_list_limit`, so it is not a domain count; `domains_total` is therefore not written) |
| `historical` | 16 monthly points | `target`, `platform`, `date_from: 2025-08-01`, `date_to`, location, language | none; items newest first | `items[]`: `year`, `month`, `metrics.mentions`, `metrics.ai_search_volume` |
| `multi_target_metrics` | competitor counts | `targets: [{key: <domain>, target: [<domain entity>]}]` (2 to 10 sets), `platform`, location, language, `limit` | `limit` max 1,000 | `items[]`: `key`, `total.mentions`, `total.ai_search_volume` |
| `locations_and_languages` | market availability | none (GET) | none | `location_code`, `location_name`, `available_languages[]`: `language_code`, `available_platforms`, `responses_count` |

`top_mentioned_pages` and `top_mentioned_domains` are **not called**: pages, domains and every card measure derive from
the stored answers at read time (plan, data model section), so a count and the rows behind it always agree, and the
two calls would add cost without adding a number the page shows. Their schemas were not needed; `top_mentioned_pages`
was not read at all.

Name mapping from the plan's draft: `offset_token` is `search_after_token`, `fan_out` is `fan_out_queries`, `ai_model`
is `model_name`, `position` of a source is `rank` on the new endpoints.

## Which calls bill per row

All of them: each returned row is a billed row. `target_metrics` returns one task with nested groups and an empty
`items`; whether the nested group entries count as rows is **not stated**. The estimate therefore assumes the
worst case, that every returned row and every group entry bills.

## Estimate formula (task 6)

Per platform: `search_mentions` (0.10 + 0.001 x rows_requested) plus `target_metrics` (0.10 + 0.001 x group entries, at most 7 groups x
`internal_list_limit` 10 = 70; the call sends no `internal_list_limit`, default 10) plus `historical` (0.10 + 0.001 x 16 months) plus
`multi_target_metrics` (0.10 + 0.001 x competitor sets, at most 10) plus `locations_and_languages` (free). Inputs:
platforms read (1 or 2), `rows_requested` (default 300 per platform), competitor count (at most 10). Worst case for the own site, two platforms, 300 rows: 2 x (4 x 0.1 + 0.001 x (300 + 70 + 36 + 10)) = $1.632 (the
code in `collectors/footprint_runs.py` is the single statement of it; history is capped at 36 months). Observed cost of the preview's read: $1.177.

## Unconfirmed (check on the first real run, do not trust the fixtures for these)

1. Exact shape of `sources_domain` and `multi_target_metrics` item groups on a real answer.
2. Whether `historical` honours `platform` omitted (both) or needs one call per platform; the code sends one per platform.
3. Whether nested group entries in `target_metrics` bill as rows.
4. `top_mentioned_pages` schema (unused).
5. The docs table says `current_offset`, the sample says `offset`; the parser ignores both.
