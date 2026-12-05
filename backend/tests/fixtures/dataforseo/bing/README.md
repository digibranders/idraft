# Bing fixtures (captured)

**Captured from the live DataForSEO API on 2026-12-05** by `backend/spikes/s25_bing_checks.py`
(Bing design phase 0, plan `docs/superpowers/plans/2026-12-05-bing-phase-0-checks.md`). These are
real answers, not synthetic ones. Nothing was removed from them: they held no login, password or
Basic auth value (the runner checks each answer before it writes it). DataForSEO answers carry no
account data for these endpoints.

| File | Endpoint | Entries |
|---|---|---|
| `serp_languages.json` | `GET /v3/serp/bing/languages` (free) | 49 |
| `keywords_data_languages.json` | `GET /v3/keywords_data/bing/languages` (free) | 3 |
| `live_advanced_<name>.json` | `POST /v3/serp/bing/organic/live/advanced` | one search each, see `registry.json` |

Two location lists are not kept here, because they are too large to commit and no test reads them:
`GET /v3/serp/bing/locations` (269427 entries, 54 MB) and `GET /v3/keywords_data/bing/locations`
(20537 entries, 4.1 MB). Both are free. `python -m spikes.s25_bing_checks lists --scratch DIR` fetches
them again. Their counts and their comparison with the Google list are in the findings report.

Ten live answers are kept (`registry.json` lists them). Two more searches, `de_desktop` and
`ae_desktop`, came back with status 40102 "No Search Results." and are not kept.

The SERP answers come from the live method. Phase 2 reads `task_get/advanced` answers of the
standard queue; the design and DataForSEO say the result shape is the same, which phase 2 checks
on its first real standard answer.

`registry.json` records each SERP file's sha256 and `schema_hash`, as `../serp/registry.json`
does. No test reads it yet: phase 2 adds the parser path test for Bing.

## Recapture (standard queue and richer queries)

`python -m spikes.s25_bing_checks recapture --cap 0.10` ran once on 2026-12-05. It posted six
standard tasks (`task_post`, then `tasks_ready` and `task_get/advanced`) and made two live calls.
It spent 0.0076 USD. `registry_recapture.json` lists the four answers kept; `registry.json` is
unchanged.

| File | Query | Kind |
|---|---|---|
| `task_get_advanced_std_nyc_dentist.json` | "dentist", New York City 1023191, en | standard |
| `task_get_advanced_std_us_iphone.json` | "iphone 15 price", US 2840, en | standard |
| `live_advanced_live_us_crm.json` | "best crm software", US 2840, en | live |
| `live_advanced_live_us_iphone.json` | "iphone 15 price", US 2840, en | live |

Four standard tasks came back with status 40102 "No Search Results." and are not kept:
`std_us_zero_trust`, `std_us_crm`, `std_de_zero_trust` and `std_ae_dubai`. Each was charged
0.0006 USD. All four kept answers hold only `organic` items.

## Synthetic

| File | Origin |
|---|---|
| `task_get_advanced_no_results.json` | Written by hand for phase 2 tests, from the shape of `../serp/serp_no_results.json` and the echo of `task_get_advanced_std_us_iphone.json`; the real 40102 answers were not kept. It is in neither registry. |
