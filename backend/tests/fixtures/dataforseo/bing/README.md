# Bing fixtures (captured)

**Captured from the live DataForSEO API on 2026-12-05** by `backend/spikes/s25_bing_checks.py`
(Bing design phase 0, plan `docs/superpowers/plans/2026-12-05-bing-phase-0-checks.md`). These are
real answers, not synthetic ones. Nothing was removed from them: they held no login, password or
Basic auth value (the runner checks each answer before it writes it). DataForSEO answers carry no
account data for these endpoints.

| File | Endpoint | Entries |
|---|---|---|
| `serp_languages.json` | `GET /v3/serp/bing/languages` (free) | 49 |
| `keywords_data_locations.json` | `GET /v3/keywords_data/bing/locations` (free) | 20537 |
| `keywords_data_languages.json` | `GET /v3/keywords_data/bing/languages` (free) | 3 |
| `live_advanced_<name>.json` | `POST /v3/serp/bing/organic/live/advanced` | one search each, see `registry.json` |

`GET /v3/serp/bing/locations` (269427 entries, 54 MB) is not kept here: it is too large to commit.
Its counts and its comparison with the Google list are in the findings report.

Ten live answers are kept (`registry.json` lists them). Two more searches, `de_desktop` and
`ae_desktop`, came back with status 40102 "No Search Results." and are not kept.

The SERP answers come from the live method. Phase 2 reads `task_get/advanced` answers of the
standard queue; the design and DataForSEO say the result shape is the same, which phase 2 checks
on its first real standard answer.

`registry.json` records each SERP file's sha256 and `schema_hash`, as `../serp/registry.json`
does. No test reads it yet: phase 2 adds the parser path test for Bing.
