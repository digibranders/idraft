# Bing phase 0: findings

2026-12-05. Four free Bing lists and the free Google SERP location list were read, 12 live Bing SERP calls were made, and the offline comparison was run. The paid run cost 0.026 USD of the 0.10 USD cap.

## What was read

| Endpoint | Status | Entries |
|---|---|---|
| `GET /v3/serp/bing/locations` | 20000 | 269427 (54 MB, not committed) |
| `GET /v3/serp/bing/languages` | 20000 | 49 |
| `GET /v3/keywords_data/bing/locations` | 20000 | 20537 (4.1 MB, not committed) |
| `GET /v3/keywords_data/bing/languages` | 20000 | 3 |
| `GET /v3/serp/google/locations` (scratch only) | 20000 | 270392 |

The development database was not read: the dev stack was not running, so the `stored` command did not run and there is no `stored.json`. The comparison used the 11 locations of the two hand-written sample fixtures (`locations.json`, `locations-india-gulf.json`) and the full Google list as the stand-in for `core.locations`. The "dev database" groups in the report therefore show 0 of 0 and say nothing.

Production was not read (AGENTS.md rule 6). To settle the codes in use there, the owner or the ops session runs the `used_locations` and `used_languages` queries of `STORED_SQL` in `backend/spikes/s25_bing_checks.py`, read-only.

Paid run: 12 calls, 0.026 USD. Ten answers were kept (`backend/tests/fixtures/dataforseo/bing/registry.json`). `de_desktop` (Germany 2276, `de`) and `ae_desktop` (UAE 2784, `en`) came back with status 40102 "No Search Results." and still cost money. Germany 2276 and UAE 2784 exist in the Bing SERP location list with the same code and country name, so the 40102 is not a location code mismatch. It is unexplained and needs a question to DataForSEO support.

## Locations

Bing SERP locations against the Google SERP list (270392 entries):

- Same code, name and type: 269427
- Same code, other name or type: 0
- Same name, other code: 0
- Only in Bing: 0
- Only in Google: 965 (City 210, District 175, Municipality 156, Region 78, Postal Code 76, Neighborhood 70, Prefecture 45, Department 39, Country 33, Governorate 20, Canton 20, Province 13, State 13, County 11, Division 3, Autonomous Community 2, Congressional District 1)

There are no "differs" and no "renumbered" rows, so there are no tables for them.

Bing SERP list by type: 37 types, Postal Code 131095, City 64274, Municipality 23248, District 17633, Neighborhood 15122, Sub District 4282, County 3686, Commune 2625, and 29 smaller ones.

Sample fixture locations (11) missing from the Bing SERP list: 0.

Bing keyword data locations against Google:

- Same code, name and type: 20537
- Same code, other name or type: 0
- Same name, other code: 0
- Only in Bing: 0
- Only in Google: 249855 (Postal Code 131171, City 47350, Municipality 23404, District 17808, and the rest)

Bing keyword data list by type: City 17134, County 3066, DMA Region 210, State 75, Region 29, Province 14, Country 6, Territory 3.

Sample fixture locations missing from the Bing keyword data list: 5 of 11 (Country 3, State 1, City 1): India 2356, Saudi Arabia 2682, United Arab Emirates 2784, Andhra Pradesh 20453, Mumbai 1007785. Only 6 countries are in that list. Bing keyword data is not usable for these locations.

Dev database groups: 0 of 0, not read.

## Location list shape

`read_locations` (the Google reader) read all three location lists with 0 entries skipped: Bing SERP 269427, Bing keyword data 20537, Google 270392. Every list has the same five field names as Google, in the same order: `location_code`, `location_name`, `location_code_parent`, `country_iso_code`, `location_type`. The first entry of the Bing SERP list and of the Google list is the same row (2004, Afghanistan, no parent, AF, Country).

## Languages

Bing SERP languages (49): ar, bg, ca, cs, da, de, el, en, en-GB, es, et, eu, fi, fr, gl, gu, he, hi, hr, hu, is, it, ja, kn, ko, lt, lv, mr, ms, nb, nl, no, pa, pl, pt-BR, pt-PT, ro, ru, sk, sl, sv, ta, te, th, tr, uk, vi, zh-CN, zh-TW.

- Not in Bing, from the web form list: pt, zh. Bing has only the regional forms.
- Not in Bing, from the dev database: not read.
- Bing codes our `LanguageCode` (`^[a-z]{2}$`) would refuse: en-GB, pt-BR, pt-PT, zh-CN, zh-TW.

Bing keyword data languages (3): de, en, fr. Not in Bing, from the web form list: ar, cs, da, es, fi, hi, it, ja, ko, nl, no, pl, pt, ru, sv, tr, zh. No Bing keyword data code is refused.

## Bing SERP answers

| Fixture | Device | Item types | Copilot | Copilot fields | Unmapped |
|---|---|---|---|---|---|
| live_advanced_us_desktop_copilot | desktop | organic | no |  | none |
| live_advanced_us_mobile_copilot | mobile | organic, related_searches | no |  | none |
| live_advanced_us_desktop_brand | desktop | organic | no |  | none |
| live_advanced_in_desktop_mssp | desktop | organic | no |  | none |
| live_advanced_city_desktop_local | desktop | organic | no |  | none |
| live_advanced_city_mobile_mumbai | mobile | organic, related_searches | no |  | none |
| live_advanced_spare_copilot_1 | desktop | organic | no |  | none |
| live_advanced_spare_copilot_2 | desktop | organic | no |  | none |
| live_advanced_spare_local_1 | desktop | organic | no |  | none |
| live_advanced_spare_local_2 | mobile | organic, related_searches | no |  | none |

- Types seen: organic, related_searches. That is all. No local pack (also for "dentist" and "pizza" at New York City), no people_also_ask, no featured_snippet, no answer_box, no `ai_overview`.
- Types with no `FEATURE_TYPES` entry: none.
- Mapped codes not seeded in `seo.serp_feature_types`: none.
- `se_results_count` was 0 in every mobile answer (3 of 3). Desktop answers had real counts (50 to 75500).
- `tasks[].data` keys only in Bing: api, function, keyword, se, se_type. Keys only in the Google live fixture: none. The answers echo `location_code`, `language_code`, `device`, `os` and `depth` as posted.
- Google parser paths missing from the Bing answers: `tasks[].result[].items[].related_result[].url`, `tasks[].result[].items[].links[].url`, `tasks[].result[].items[].references[].url`, `tasks[].result[].items[].asynchronous_ai_overview`, `tasks[].result[].items[].markdown`, `tasks[].result[].items[].items[].text`, `tasks[].result[].items[].items[].markdown`. These belong to item types that were not seen (sitelinks, Copilot), so their absence says little.

## Contradicts the design?

- Design 4.4 and 5.1 item 5, every stored and sample location has a Bing entry with the same code and name: No for the Bing SERP list. All 11 sample locations are present and 269427 of 270392 Google entries match on code, name and type. The dev database was not read and production was not read, so this is checked against the samples and the full Google list only. 965 Google entries have no Bing entry (City 210, District 175, Municipality 156, Region 78, Postal Code 76, and others); whether any is in use is not known until the stored queries run. `core.provider_location_map` needs no Bing value on this evidence.
- Design 4.4, city-level Bing SERP locations exist: No contradiction. Bing has 64274 City entries. Two live calls used Bing city names (New York City, code 1023191; Mumbai, code 1007785) and both succeeded.
- Design 4.4, codes "often match": No. 99.64 percent of Google codes (269427 of 270392) are in Bing with the same name and type, and no code is renumbered.
- Design 4.3, Bing keyword data has its own location list and its languages are English, French and German only: No. The list has 20537 entries and the languages are de, en, fr. It has only 6 countries, so it does not cover India, Saudi Arabia or the UAE.
- Design 4.4, the Copilot answer (`ai_overview`) came back in the first live answer when Bing showed it: Inconclusive. None of the 10 answers held an `ai_overview` item, including 2 desktop queries and 1 mobile query chosen to attract one and 2 spare ones.
- Design 4.1, the Copilot item has `markdown`, elements and references: Inconclusive. No Copilot item was captured, so the Copilot fields column is empty.
- Design 4.1, the item types seen are within the 20 listed: Yes, but far fewer were seen. Only `organic` and `related_searches` appeared.
- Design 5.1 item 2, types seen with no code in `seo.serp_feature_types`: No. `related_searches` is mapped and seeded. Phase 2 still adds `copilot_answer` from the design; it could not be confirmed against a real answer.
- Design 4.4, Bing took a body with only `keyword`, `location_code`, `language_code`, `device`, `os`, `depth`, and echoed them in `tasks[].data`: No contradiction for 10 of 12 calls. The echo is complete and matches the Google keys. The other 2 calls (`de_desktop`, `ae_desktop`) returned 40102 "No Search Results." for the same kind of body; the cause is unexplained and is a question for DataForSEO support.
- Payload shape, Google parser paths missing and `tasks[].data` keys that differ: The seven paths listed above are missing, all for item types not seen. `tasks[].data` differs by no key.

## Notes for phase 2

- Add a test like `test_every_path_the_parser_reads_exists_in_the_fixtures` (`backend/tests/providers/dataforseo/test_serp_parse.py`) for the Bing parser's `READS_PATHS`, reading `tests/fixtures/dataforseo/bing/registry.json`, plus the schema hash and the every-fixture-parses tests. Add a `task_get/advanced` Bing fixture from the first standard run. Also capture a real Copilot answer, a local pack and a people_also_ask item before the parser claims to handle them; this run found none.
- The location map: Bing SERP codes equal the Google codes in 99.64 percent of the list, with no renumbering, so a Bing value in `core.provider_location_map` is not needed on this evidence. Confirm with the stored queries on the dev database and, by the owner or the ops session, on production. Ask DataForSEO support why Germany (2276, `de`) and the UAE (2784, `en`) returned 40102, and use pt-BR, pt-PT, zh-CN and zh-TW as Bing language codes only after `LanguageCode` accepts them.

## Recapture (standard queue and richer queries)

Run once the same day for 0.0076 USD (6 standard tasks, 2 live calls). Fixtures: `task_get_advanced_std_nyc_dentist.json`, `task_get_advanced_std_us_iphone.json`, `live_advanced_live_us_crm.json`, `live_advanced_live_us_iphone.json`, listed in `registry_recapture.json`.

- Item types: `organic` only in all four kept answers. No `ai_overview`, `local_pack`, `people_also_ask`, `featured_snippet` or `answer_box`.
- Standard and live gave the same answer type and the same `se_results_count` (32000) for "iphone 15 price".
- 40102 "No Search Results." came back for 4 of 6 standard tasks (US "what is zero trust security", US "best crm software", Germany `de`, UAE `en`), each charged 0.0006 USD. The two US queries had results on live.
- The standard dentist task at New York City (1023191) echoed a country-level `check_url` (`cc=us`).
- Nothing was retried.
