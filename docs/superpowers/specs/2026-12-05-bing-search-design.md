# Bing as a second search engine: design

Date: 2026-12-05. Status: design agreed with the owner, not built. No code, migration or commit came out of this session.

## 1. Goal

Today the product tracks keywords on Google only. The owner wants Bing beside it:

1. Bing data appears wherever Google search data appears.
2. The add-keywords form has search engine checkboxes: Google, Bing, or both.
3. The Keywords page has a tab per search engine.

## 2. Owner decisions (2026-12-05)

| Question | Decision |
|---|---|
| How a keyword on both engines counts against the tracked keyword limit | As two tracked keywords, like desktop and mobile today |
| Checkboxes ticked when the add form opens | Google only. A project setting can change the default |
| Getting existing Google keywords onto Bing | A bulk action, "Also track on Bing". Nothing is added automatically |
| Difficulty and Intent on the Bing tab | Intent is shared with Google. The Difficulty column is not offered on the Bing tab |
| The Copilot answer in Bing results | Stored and shown as a SERP feature only. The Google AI Overview pages stay Google only |
| Bing SERP features and Copilot in the first build | Not parsed. Phase 2 stores organic ranks and Brands only; features and the Copilot answer wait until a real one is captured (phase 0 saw none) |
| Bing search volume after phase 0 | Still built, for the six countries Bing keyword data covers. Elsewhere the Google figure, labelled |
| Portuguese and Chinese on Bing | Refused (`language_not_on_bing`): Bing has only pt-BR, pt-PT, zh-CN, zh-TW. No mapping for now |
| A request for both engines that Bing cannot check | The whole request is refused, naming Bing |
| Taxonomy term keyword counts | Keep counting tracked keywords, so a keyword on both engines counts twice, like the limit |
| Bing 'No Search Results' (status 40102) | Up to 2 retries (3 tries), spaced out, every try counted in the cost ledger. When all fail the keyword keeps its last rank and shows a failed check, never "not ranked". Estimated cost per check: $0.006 with no failures, up to about $0.013 at a 67 percent failure rate with two retries, against $0.0072 on Google; the measured failure rate is quoted to the owner before collection is turned on. Nothing accepts or collects Bing until that switch is on |
| Side-by-side comparison | Wanted, as a third tab named Compare |
| When Compare ships | After the two engine tabs, as its own release |
| Where Bing has no Volume or CPC figure | Show the Google figure, muted, with a "From Google" tooltip. A column with no Bing source at all is hidden on the Bing tab |

Defaults chosen by this session, not asked. Change them if they are wrong:

- The search volume a prompt borrows from its linked keyword stays the Google figure.
- Rank drop alerts cover Bing keywords too, and the alert names the search engine.
- Bing checks use the same schedule, frequency and depth (100) as the keyword's Google checks.
- Search Console clicks and impressions columns are hidden on the Bing tab (they are Google data).
- Internal links keyword panels stay Google only for now.
- The competitors overview and the rank events feed get an engine filter that defaults to Google.
- Bing search volume is asked for `device: all`, because the metrics key has no device.

## 3. What exists

### 3.1 Already engine-aware

- `seo.tracked_keywords.search_engine` is `text NOT NULL DEFAULT 'google' CHECK (search_engine IN ('google','bing'))` and is in the unique key `tracked_keyword_identity` (`backend/src/idraft/db/migrations/versions/0011_keywords.py:107`, `:134`).
- Every rank table keys on `tracked_keyword_id`: `serp_snapshots`, `serp_features`, `domain_rank_observations`, `tracked_keyword_state`, `serp_current_results`, `rank_events` (`backend/src/idraft/db/tables.py:1033` to `:1275`). A Bing tracked keyword gets its own rows. No partitioned table needs a key or index change.
- Groups, tags and competitor overrides attach to the tracked keyword (`keyword_group_members`, `tracked_keyword_terms`, `tracked_keyword_competitors`).
- `ops.collection_tasks`, `ops.provider_cost_events` and `ops.cost_daily` carry `provider_endpoint` (or `endpoint`), which will tell Google and Bing costs apart. Their `engine_code` column means the AI platform; rank and metrics tasks write null there today (`collectors/seo_rank.py:448`).
- The list API filters by engine: `filter[search_engine]` (`backend/src/idraft/api/keywords/routes.py:314`, `filters.py:210`). Read schemas return `search_engine: 'google' | 'bing'`.
- The web table pairs rows by keyword, location, language and engine (`apps/web/src/features/rankings/keyword-pairs.ts:17`). The keyword detail header and inspector already print the engine.
- The quota counts `tracked_keywords` rows (`backend/src/idraft/keywords/writer.py:142`), so "counts as two" needs no quota change.
- The extraction spec says Bing redirect links (`bing.com/ck/a`) are unwrapped (`docs/13-ai-extraction-engine.md:123`). The code was not opened to confirm it.

### 3.2 Google only today

| Area | File | What |
|---|---|---|
| Create | `backend/src/idraft/api/schemas/keywords.py:134` | `search_engine: Literal["google"]` on create and bulk create |
| Import | `backend/src/idraft/collectors/imports.py:458` | Imports write `"google"` |
| Writer default | `backend/src/idraft/keywords/writer.py:67` | `search_engine: str = "google"` |
| SERP request | `backend/src/idraft/providers/dataforseo/serp.py` | Paths `/v3/serp/google/organic`, ledger names `serp/google/organic` and `.../live`, the `se_domain` pattern, and four flags Bing does not take |
| SERP parser | `backend/src/idraft/providers/dataforseo/serp_parse.py` | `FEATURE_TYPES` map (line 70), Google redirect handling, AI Overview reading |
| Locations | `backend/src/idraft/providers/dataforseo/locations.py`, `worker/sync_locations.py` | Reads `/v3/serp/google/locations` only |
| Metrics provider | `backend/src/idraft/providers/dataforseo/labs.py` | Labs `google/keyword_overview/live` |
| Rank workload | `backend/src/idraft/collectors/seo_rank.py:285`, `:668` | Selects `search_engine == "google"`; adapter `dataforseo_serp_google_organic_task@1`; one endpoint |
| Check now | `backend/src/idraft/api/operations/runs_repository.py:270`, `collectors/live.py:46` | Google filter, Google live endpoint |
| Metrics tables | `seo.keyword_metric_snapshots`, `seo.keyword_metrics_current` | Keyed by keyword, location, language and `source`. No engine column. `source` CHECK allows `dataforseo_labs`, `dataforseo_google_ads`, `dataforseo_clickstream` (`0011_keywords.py:253`) |
| Metrics workload | `backend/src/idraft/collectors/keyword_metrics.py:118` | Selects tracked keywords with no engine filter, one source (`dataforseo_labs`) |
| Price book | `backend/src/idraft/db/migrations/versions/0013_rank_collection.py:405` | Rows for `serp/google/organic` only |
| Add form | `apps/web/src/features/rankings/add-keywords/add-keywords-dialog.tsx:277` | `search_engine: 'google' as const`; `add-plan.ts` counts keywords x devices x countries |
| Project settings | `apps/web/src/features/project-settings/keyword-defaults-section.tsx:47` | Comment: "The API tracks Google only, so there is no search engine to choose" |
| Copy | `apps/web/messages/en.json:2771`, `:10253`, `:10273` | "Keywords are tracked on Google", rank and visibility help text name Google |
| Glossary | `docs/glossary/terms.md` P6, M12, A2; `final-list.md:28` | "Today only Google"; Search volume defined as Google searches |
| Preview | `apps/web/design-preview/kw-grouped*.js`, `kw-dialog.js` | No engine anywhere |

### 3.3 Readers that would mix Bing rows in

These read tracked keywords, rank state or metrics without naming an engine or a source. Each needs a verdict before any Bing row exists.

| Reader | File | Verdict |
|---|---|---|
| Prompt search volume from the linked keyword | `backend/src/idraft/api/ai/summary_repository.py:1043` | Pin `source` to Labs. Today it takes `max(search_volume)` over every source |
| Google AI Overview summary | `backend/src/idraft/api/ai/aio_summary.py:125` | Already pinned to Google. Keep |
| Internal links: keywords per page | `backend/src/idraft/api/internal_links/extras.py:53`, `page_sort.py:60` | Pin to Google for now (a page would list a keyword twice otherwise) |
| Crawl keyword phrases | `backend/src/idraft/collectors/crawl_enrich.py:467` | Engine-neutral: de-duplicate by phrase and page |
| Alerts on rank events | `backend/src/idraft/alerts/evaluate.py:470`, `:551` | Engine-aware: keep both, name the engine in the alert text |
| Project keyword count | `backend/src/idraft/api/projects/repository.py:167` | Counts distinct `keyword_id`, so already safe |
| Taxonomy term counts | `backend/src/idraft/api/taxonomy/repository.py:478` | Decide per count: tracked keywords (both) or keywords (distinct) |
| Keyword list, summary strip, export, groups tree | `backend/src/idraft/api/keywords/repository.py`, `group_repository.py`, web `rankings-screen.tsx` | Engine-aware through `filter[search_engine]`; the web must always send it |
| Rank events feed, competitors overview | `GET {P}/seo/rank-events`, `GET {P}/overview/competitors` | Engine-aware: add an engine filter, default Google |
| Operator CLI metric checks | `backend/src/idraft/cli.py:389` to `:444` | Pin `source` |

## 4. Provider facts (DataForSEO, read 2026-12-05)

### 4.1 Bing SERP

- Endpoints: `/v3/serp/bing/organic/` with `task_post`, `tasks_ready`, `task_get/{regular,advanced,html}` and `live/{regular,advanced,html}`. Same shape as Google. [task_post](https://docs.dataforseo.com/v3/serp/bing/organic/task_post/), [task_get advanced](https://docs.dataforseo.com/v3/serp/bing/organic/task_get/advanced/), [live advanced](https://docs.dataforseo.com/v3/serp/bing/organic/live/advanced/)
- Price per 10 results: $0.0006 standard queue, $0.0012 priority, $0.002 live. Identical to Google's base price. [Bing pricing](https://dataforseo.com/pricing/serp/bing-organic-serp-api), [Google pricing](https://dataforseo.com/pricing/google-serp/google-organic-serp-api)
- Cost of one check at depth 100, standard queue: Bing about $0.006. Google about $0.0072, because Google also pays for the async AI Overview and the poisoned-results pass (one extra unit each).
- Turnaround: standard about 5 minutes on average, priority about 1 minute, live about 6 seconds (pricing page).
- Parameters: `keyword`, `location_code`, `language_code`, `device` (desktop, mobile), `os`, `depth` (default 10), `priority`, `tag`.
- Not found on the Bing pages read (the tails of two long pages were not read): `se_domain`, `load_async_ai_overview`, `group_organic_results`, `people_also_ask_click_depth`, `resolve_poisoned_results`. The adapter must not send them (DataForSEO support confirmed Bing does not support them).
- Result item types (20): `organic`, `paid`, `featured_snippet`, `people_also_ask`, `people_also_search`, `related_searches`, `local_pack`, `map`, `images`, `video`, `top_stories`, `shopping`, `answer_box`, `carousel`, `events`, `hotels_pack`, `jobs`, `questions_and_answers`, `recipes`, `ai_overview`.
- `ai_overview` on Bing is the Copilot answer (`docs/07-dataforseo-ai-integration.md:28` already records this). It has `markdown`, elements and references.
- In the Google map but not in the Bing list: `knowledge_graph`, `discussions_and_forums`, `perspectives`, `short_videos`, `popular_products`, `commercial_units`, `twitter`. New from Bing: `carousel`, `events`, `hotels_pack`, `jobs`, `map`, `questions_and_answers`, `recipes`.

### 4.2 Bing keyword data

- Source: Bing Ads, under `/v3/keywords_data/bing/`. Endpoints: search volume, search volume history, keywords for site, keywords for keywords, keyword performance, keyword suggestions for URL, audience estimation. [overview](https://docs.dataforseo.com/v3/keywords_data/bing/overview/)
- Search volume returns `search_volume` (monthly average, rounded to tens), `cpc`, `competition` (0.1, 0.5 or 0.9 only), `monthly_searches` for 24 months, per `device` (all, desktop, mobile, tablet; one per request). [search volume live](https://docs.dataforseo.com/v3/keywords_data/bing/search_volume/live/)
- Price: $0.06 a task on the standard queue, $0.09 live, whatever the keyword count. [pricing](https://dataforseo.com/pricing/keywords-data/bing-ads). Google Labs costs $0.012 a call plus $0.00012 a keyword. So five keywords cost $0.0126 on Google and $0.06 on Bing; 700 keywords cost $0.096 on Google and $0.06 on Bing in one task (1000 keywords per task, confirmed by DataForSEO support). Bing volume must be batched per location and language, on the standard queue.
- One keyword in a restricted category (weapons, tobacco, drugs, violence, terrorism) returns no data for the whole batch (pricing page). The workload must split and retry a batch that comes back empty.
- The previous month's data can take up to 72 hours to appear.
- No Bing `keyword_overview` and no Bing search intent in DataForSEO Labs. Bing bulk keyword difficulty exists but "supports the US location only". [Labs Bing overview](https://docs.dataforseo.com/v3/dataforseo_labs/bing/overview/), [bulk keyword difficulty](https://docs.dataforseo.com/v3/dataforseo_labs/bing/bulk_keyword_difficulty/live/)

### 4.3 Locations and languages

- Bing has its own lists: `/v3/serp/bing/locations`, `/v3/serp/bing/languages`, `/v3/keywords_data/bing/locations`. [SERP locations](https://docs.dataforseo.com/v3/serp/bing/locations/), [SERP languages](https://docs.dataforseo.com/v3/serp/bing/languages/)
- Country codes match in the examples seen (2840 United States, 2036 Australia). The pages do not state that the numbering is the Google Ads geo target list.
- The SERP locations sample shows Country and State types. City-level support was not confirmed.
- Bing keyword data has its own location list, separate from the SERP one. Search volume supports English, French and German only (confirmed by DataForSEO support). Volume and CPC on the Bing tab therefore exist only for keywords in those three languages; for every other language the "From Google" fallback applies. This is a firm limit, not a risk.

### 4.4 Answers from DataForSEO support (website chat, 2026-12-05) and what is still open

Answers received, as relayed by the owner (not from the public docs):

- Bing has no poisoned-results problem and no equivalent parameter: it does not serve altered results to automated requests. Set `location_code`, `language_code`, `device` and `os`. A `check_url` option can verify results.
- `se_domain`, `group_organic_results`, `people_also_ask_click_depth` and `load_async_ai_overview` are not supported for Bing organic.
- Max `depth`: 700 for the standard method, 200 for live. Both correct. Every profile here checks depth 100.
- Bing search volume: 1000 keywords per task, for standard and live.
- Bing keyword data (search volume) supports English, French and German only. `keyword_performance` has a broader matrix at `GET /v3/keywords_data/bing/keyword_performance/locations_and_languages`, but it returns ad performance, not search volume.
- City-level Bing SERP locations are supported (`location_code`, `location_name` or `location_coordinate`).
- Bing location codes often match Google's but not always: pull them from `GET /v3/serp/bing/locations`.
- The Bing `ai_overview` (Copilot answer) comes back in the first response whenever Bing shows it. No second request.

Still open:

| Item | Why it matters | How to settle |
|---|---|---|
| Bing SERP location codes equal `core.locations` ids | DataForSEO says they often match but not always (US 2840 matches) | Phase 0: pull `GET /v3/serp/bing/locations`, compare with `core.locations`, store differences in the location map |
| Full Bing SERP language list (a sample showed 43 entries) | A project language Bing does not have cannot be tracked there | Phase 0: fetch the free list |
| Bing keyword data location list (`GET /v3/keywords_data/bing/locations`) | Decides where Bing Volume and CPC can exist | Phase 0: fetch and compare |
| Bing Labs pricing | Only if US difficulty is added later | Not needed now |

### 4.5 Phase 0 findings (2026-12-05, cost $0.026)

Full report: `docs/superpowers/plans/2026-12-05-bing-phase-0-findings.md`. Fixtures: `backend/tests/fixtures/dataforseo/bing/`.

Settled, as the design assumed:
- Bing SERP location codes equal Google's. 269427 of 270392 Google locations (99.64 percent) exist in the Bing list with the same code, name and type. None is renumbered. So `core.provider_location_map` needs no Bing value (5.1 item 5 is dropped). 965 Google locations have no Bing entry (mostly cities, districts and municipalities); which of them are in use is unknown until the stored queries run on the dev and production databases.
- City level exists (64274 Bing cities). Calls at New York City and Mumbai worked.
- Both Bing location lists read with the existing reader, 0 skipped, same five fields.
- Bing SERP languages: 49. No plain `pt` or `zh`, only `pt-BR`, `pt-PT`, `zh-CN`, `zh-TW`, `en-GB`. The API's `LanguageCode` (two letters) refuses those five.

Contradicts the design:
1. **Bing search volume covers six countries only.** The Bing keyword data location list holds Australia, Canada, France, Germany, the United Kingdom and the United States (plus their regions and cities), in English, French and German. It has no India, no United Arab Emirates and no Saudi Arabia. For a project in those places the Bing tab has no Bing Volume or CPC at all. This weakens the owner decision "Volume and CPC come from Bing" and phase 4.
2. **Bing SERP answers were sparse.** Ten captured answers held only `organic` and, on mobile, `related_searches`. No local pack ("dentist" and "pizza" at New York City), no People also ask, no featured snippet, no answer box, no Copilot answer (`ai_overview`), even for queries chosen to attract one. `se_results_count` was 0 on every mobile answer. The Bing SERP feature list in 4.1 is what the API can return, not what it returned here. The Copilot decision (a SERP feature only) cannot be built or tested against a real answer yet.
3. **Two calls returned status 40102 "No Search Results" and were charged:** Germany (2276) in German and the United Arab Emirates (2784) in English. Both codes exist in the Bing list, so it is not a code mismatch. Cause unknown.

Recapture (same day, $0.0076, fixtures `task_get_advanced_*` and `live_advanced_live_*` in `backend/tests/fixtures/dataforseo/bing/`):
- The standard queue returns the same thing as live: for "iphone 15 price" both gave `organic` only with `se_results_count` 32000. Richer queries ("best crm software", "iphone 15 price") gave `organic` only too. In 14 kept answers over two runs the only item types are `organic` and `related_searches`. The request shape is not the cause, as far as the parameters DataForSEO documents for Bing go.
- **Status 40102 "No Search Results" is intermittent and charged.** 4 of 6 standard tasks returned it, including two US queries ("what is zero trust security", "best crm software") that returned results on live, plus Germany and the UAE again. Each was charged $0.0006. Phase 2 must treat 40102 on Bing as a failed check to retry and count, never as "not ranked" or "beyond depth", and the cost ledger must record the charge.
- The dentist task echoed a country-level `check_url` (`cc=us`) with city location 1023191, so whether Bing applied the city location is not shown.

Open after phase 0: the Copilot answer and richer SERP features (needs more captures, the standard queue, or an answer from DataForSEO support); the 40102 cause; production locations in use.

No gap was found that needs a provider other than DataForSEO.

## 5. Design

### 5.1 Data model

One keyword text in `seo.keywords`, one `seo.tracked_keywords` row per engine. This is what the schema already says, so there is no backfill: every existing row is `'google'` by default.

Changes needed:

1. `seo.keyword_metric_snapshots.source`: add `'dataforseo_bing_ads'` to the CHECK. `source` is already in the key of `keyword_metrics_current`, so Bing volume sits beside Labs volume for the same keyword, location and language with no key change. Use `ADD CONSTRAINT ... NOT VALID` then `VALIDATE` so the table is not locked for the scan. The table is not partitioned.
2. `seo.serp_feature_types`: add `copilot_answer` and the Bing-only types that are worth showing. The Bing parser maps provider `ai_overview` to `copilot_answer`, never to `ai_overview`. For Bing snapshots `has_ai_overview` is false and the `aio_*` columns of `tracked_keyword_state` stay null, so no Google AI Overview reader can pick them up.
3. `ops.provider_price_book`: rows for `serp/bing/organic` (standard, priority, live) and `keywords_data/bing/search_volume`.
4. Project settings JSON (`settings.seo`): `default_search_engines`, default `["google"]`. No table change.
5. If phase 0 finds Bing location codes that differ, `core.provider_location_map` needs a way to hold a Bing value. Its key is `(provider_code, location_id)`, so that would mean a `dataforseo_bing` provider row or an engine column. Decide after the check. If the codes match, the `supports` array marks which locations Bing has.

Not changed: `tracked_keywords`, every partitioned rank table, the quota table, `ai.engines`.

### 5.2 Provider and collectors

- A second `TaskEndpoint` for Bing beside `ENDPOINT` in `serp.py` (base `/v3/serp/bing/organic`, payload slug `serp_bing_organic_advanced`), with its own task body that omits the Google-only flags.
- A Bing feature map and parser path in `serp_parse.py`. Organic rows, ranks and domain resolution are shared code. Types with no entry in `serp_feature_types` must be handled the way unknown Google types are today (not verified in this session how `other:<type>` is stored against the foreign key).
- `seo_rank` selects both engines and picks the endpoint per tracked keyword. Costs split per engine by the endpoint name (`serp/bing/organic`), which `cost_daily` already keys on. `engine_code` stays null, as for Google rank tasks. The idempotency key already contains the tracked keyword id, so Google and Bing tasks cannot collide.
- Same budget, retry and schedule rules. A Bing check is one more task in the same run.
- Check now (`collectors/live.py`) gets the Bing live endpoint.
- Metrics: Labs `keyword_overview` keeps running for every keyword (it supplies intent). A new Bing volume step runs only for keywords that have an active Bing tracked keyword, batched per location and language, standard queue, `device: all`, with the split-and-retry rule for restricted keywords. A keyword whose language or location Bing keyword data does not cover is not asked for.
- Locations: sync the Bing list into the location map so the add form can refuse a location Bing does not have.

### 5.3 API

- `TrackedKeywordCreate.search_engine` accepts `'bing'`. Bulk create takes `search_engines: ['google','bing']` and makes a row per engine, the way `device: both` makes two rows. The quota preview counts keywords x countries x devices x engines.
- New bulk action: `POST {P}/tracked-keywords/bulk-track-on` (name to settle) taking tracked keyword ids and a target engine. It copies location, language, device, depth profile, schedule, target URL, intent, groups and tags, skips rows that already exist, and returns the count it would add for the confirm step.
- The list returns volume and CPC from the row's own engine source. Difficulty is null on Bing rows. Intent is copied from the keyword's Google value.
- Imports gain an engine default.
- A compare read (phase 5): one row per keyword, location, language and device with both ranks and the gap, sortable server-side.
- `backend/openapi/v1.json` is regenerated in the backend commit; `pnpm gen:api` follows in its own web commit (AGENTS.md).

### 5.4 Web

Add-keywords form (`add-keywords-dialog.tsx`, `add-plan.ts`):
- A "Search engine" checkbox group: Google, Bing. Google ticked by default, or the project default. At least one must be ticked.
- The existing count line multiplies by engines, so the user sees the tracked keywords used before submitting.
- A location or language Bing does not support disables Bing for that choice with a short reason.

Keywords page (`rankings-screen.tsx`):
- Tabs: "Google search", "Bing search", later "Compare". The tab lives in the URL (UI rule 15) and sets `filter[search_engine]` on every read: list, summary strip, groups tree, export, select-all.
- Shared across tabs: search text, filters, groups, tags, device scope, country scope, density.
- Per tab: rows, selection (cleared on switch), rank, volume, CPC, SERP features, Brands, sort. Column choices are saved per tab because the Bing tab has no Difficulty and no Google AI Overview column.
- Empty Bing tab: "No keywords are tracked on Bing yet", with two actions: add keywords, or go to the Google tab and use "Also track on Bing".
- Bulk action "Also track on Bing" on the Google tab (and "Also track on Google" on the Bing tab), with a confirm that states how many tracked keywords it adds against the limit.
- Compare tab (phase 5): each keyword once, with Google rank, Bing rank, the gap and both ranking pages. A keyword on one engine only shows "Not tracked" for the other.

Keyword detail and inspector: already per tracked keyword. Add a link to the same keyword on the other engine when it exists. Snapshot view labels the Copilot answer.

Project settings: Keyword defaults gains "Search engines for new keywords".

Design preview first: the Keywords preview pages (`apps/web/design-preview/kw-grouped*.js`, `kw-dialog.js`) get the tabs, the checkbox group and the bulk action with Eventus Security data before the app is changed.

### 5.5 "Everywhere Google data is", surface by surface

| Surface | Bing meaning |
|---|---|
| Keywords list, groups, summary strip, export | Per tab |
| Keyword detail, rank history, SERP snapshots, SERP features, events | Per tracked keyword, works once collection exists |
| Brands column and per-keyword competitors | Per engine, from that engine's snapshot |
| Search volume, CPC | Bing Ads figures on Bing rows. Where Bing has no data for the language or location, the cell shows the Google figure in a muted style with a "From Google" tooltip. The export carries a source column (`google` or `bing`) so the two are never mixed unseen. Sorting uses the shown value |
| Difficulty | No Bing source, so the column is hidden on the Bing tab (a Google score beside a Bing rank would mislead) |
| Intent | Shared with Google |
| Search Console clicks and impressions columns | Google data. Hidden on the Bing tab. Bing Webmaster Tools is a separate, later integration |
| Google AI Overview pages and columns | Google only. Unchanged |
| Copilot answer | A SERP feature on Bing rows: present, and whether the site is cited |
| Prompt search volume from linked keywords | Google figure only |
| Keyword-to-prompt links | Link the keyword text, not the engine. Unchanged |
| Alerts | Both engines, engine named |
| Internal links keyword panels | Google only for now |
| Competitors overview, rank events feed | Engine filter, default Google |
| Schedules and runs | Same schedules. Runs list shows the engine per task |
| Costs page | Split by endpoint |
| Quota | Each engine row counts |
| Imports | Engine default on the import |

### 5.6 Wording

Checked against `docs/glossary/final-list.md`. Terms change in `docs/glossary/terms.md` first.

- "Search engine" stays the term (P6). Values: "Google", "Bing". Never "Engine" alone, never "Platform" for these.
- P6 loses "Today only Google". M12 (Search volume) becomes "searches on the keyword's search engine". A2 (SEO) drops "Google search" for "search engines".
- Tab labels: "Google search", "Bing search", "Compare".
- Checkbox group label: "Search engine". Bulk actions: "Also track on Bing", "Also track on Google".
- New term to add: "Bing Copilot answer", always with "Bing", by the same rule that keeps "Google" in "Google AI Overview". It is a SERP feature, not a platform.
- "SERP snapshot" gloss on first use becomes "results page" with the engine named.
- `en.json:2771` "Keywords are tracked on Google" and the rank help texts at `:10253` and `:10273` take the engine as a value.

## 6. Phases

| Phase | What | Visible |
|---|---|---|
| 0. Checks (done 2026-12-05) | Bing locations and languages compared, real Bing payloads captured as fixtures, Bing keyword data location list fetched. Cost $0.026. Findings in 4.5 | No |
| 1. Pin the readers | Every reader in section 3.3 gets its verdict. Ships alone | No |
| 2. Bing rank collection | Endpoint, parser for organic results and Brands only, price book, workload, check now, create and bulk create accept Bing, bulk "track on" action, alerts wording. SERP features and the Copilot answer are not parsed until a real one is captured (owner decision after phase 0) | API only. Requirements from the recapture: status 40102 "No Search Results" is a failed check that is retried (the plan states how many times) and counted in the cost ledger, never stored as "not ranked" or "beyond depth"; when every try fails the keyword shows a failed check, not a rank; the owner gets a per-keyword Bing cost that includes the charged empty answers before collection is turned on |
| 3. Web | Preview pages, then add form checkboxes, tabs, bulk action, detail link, project default, glossary and copy | Yes: first useful release |
| 4. Bing search volume | Metrics source and Bing volume step for the six countries Bing keyword data covers (US, UK, Canada, Australia, France, Germany) in English, French and German; everywhere else the Bing tab shows the Google figure labelled "From Google". Helps no India or Gulf project (owner decision after phase 0) | Yes |
| 5. Compare tab | Compare read and table | Yes |
| Later | Bing Copilot as an AI platform, US-only Bing difficulty, Bing Webmaster Tools data | |

Phases 2 and 3 together are the smallest release that is useful: Bing ranks, SERP features and Brands, with the Volume column empty on the Bing tab until phase 4. Phases 3 and 4 can run in parallel after 2 (web and backend sessions touch different files).

## 7. Risks

- A reader missed in phase 1 shows a keyword twice or mixes a Bing rank into a Google number. Mitigation: phase 1 ships before any Bing row can be created, with a test per reader that seeds a Bing row.
- Location mismatch: a Bing code that differs from the stored id checks the wrong place silently. Mitigation: phase 0, and refuse Bing for a location that is not in the Bing list.
- Bing volume batches fail whole on one restricted keyword. Mitigation: split and retry. Batches are up to 1000 keywords per task.
- Bing volume is priced per task. A check after every small add costs $0.06 each. Mitigation: batch on a timer, standard queue.
- Check spend for a project that tracks everything on both engines rises by about 83 percent (0.006 over 0.0072). The quota covers it because each engine row counts.
- Bing results have fewer feature types. DataForSEO support says Bing needs no poisoned-results correction, so Bing ranks are taken as returned. The first Bing runs should be spot-checked by hand against bing.com for a few keywords.
- Saved table layouts and saved views hold column lists. Per-tab columns need a new layout key so existing saved layouts keep working (`core.layouts.screen`).

## 8. Left out

- Bing Webmaster Tools clicks and impressions (doc 18 already plans it as its own integration).
- Copilot as an AI platform with visibility numbers.
- Bing keyword difficulty.
- Yahoo, DuckDuckGo or any third engine. The `search_engine` CHECK would need widening.
- Per-engine schedules or frequencies.
- Automatic Bing tracking for whole projects.

## 9. Not checked in this session

- The seed rows of `seo.serp_feature_types` and how an unknown provider type is stored against the foreign key.
- `collectors/planner.py`, `budget.py`, `dispatcher.py` and `seo_rank_ingest.py` line by line. The Google assumptions listed come from searches for the engine filter and endpoint names.
- Whether `keyword_metrics_current` has its own `source` CHECK.
- Reports (`backend/src/idraft/api/reports`, `apps/web/src/features/reports`) and the web competitors and costs features: not opened.
- Web files a search matched but that were not opened: `features/ai-overview/insights/use-insights.ts`, `features/prompts/topic-drawer/in-search.tsx`, the layouts specimens (`features/layouts/live-*.tsx`, `customize-specimen.tsx`), `features/project-settings/schedule-queries.ts`.
- `docs/design-system/` pages for tabs and saved views: only `AI_DEVELOPMENT_UI_RULES.md` and the `DESIGN_SYSTEM.md` index were read.
- The provider facts in section 4 come from one read of the DataForSEO pages through a fetch agent. Parameter lists are that agent's summary of long pages, not copied text. Prices were quoted from the pricing pages. Nothing was called against the API.
- No tests, lint or build were run. No code changed.
