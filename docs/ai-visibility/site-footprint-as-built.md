# Site footprint API: as built (WP-78)

Written 2026-12-03 after tasks 1 to 11 landed on `develop` (last code commit 3294bf5d). The plan is
`docs/superpowers/plans/2026-12-03-ai-wp-78-site-footprint-api.md`; the package is
`work-packages/WP-78-site-footprint-api.md`. This note says what shipped, where it differs from the plan and what
was not verified.

## What it is

A read of how often AI answers cite a project's site and its brands, taken from the DataForSEO LLM Mentions
dataset (third party, modeled demand, refreshed on a 60 day cycle). It is never mixed with the project's own tracked
prompts. Platforms: Google AI Overview in the project's market, and ChatGPT fixed to US and English. Contract and
fields: `docs/spikes/2026-12-03-llm-mentions-contract.md`.

## Tables (migration 0052, schema `ai`)

| Table | Holds |
|---|---|
| `footprint_reads` | one read per (project, brand): state, trigger, cost estimate, cost, market, timestamps |
| `footprint_totals` | per read and platform: answer and volume totals, answers stored, market location |
| `footprint_answers` | one row per answer: question, modeled volume, first and last seen, sources, fan out |
| `footprint_history` | monthly points per read and platform, capped at 36 months |
| `footprint_competitors` | co-cited domains per read |
| `footprint_brands` | the added brands of a project |

All six carry row level security (`tenant_isolation`). A partial unique index allows one active read per
(project, brand). A trigger (`ai.footprint_brands_limit`, advisory lock, no execute for PUBLIC) holds a project to 5
live added brands, so two concurrent adds cannot make a sixth. The migration also adds `llm_mentions` to the
workload and budget CHECKs and two price book rows: `llm_mentions/request` at $0.10 and `llm_mentions/row` at $0.001.

## Routes

Twelve routes under `/workspaces/{w}/projects/{p}/ai/site-footprint`:

| Route | Permission | Notes |
|---|---|---|
| GET overview, pages, pages/{id}, prompts, prompts/{id}, competition, first-party, brands | `data:read` | offset pagination; `platform` is all, chatgpt_web, google_ai_overview, gemini_web or google_ai_mode; `brand` is a domain |
| POST refresh-estimate | `runs:trigger` | the worst case cost of one read |
| POST refresh | `runs:trigger` | 202; body carries the estimate the user saw |
| POST brands | `projects:write` | 201 |
| DELETE brands?domain= | `projects:write` | 204 |

States of the overview: `disabled`, `no_market`, `market_unavailable`, `no_read`, `reading`, `ready`. Stored data
stays readable when the installation flag is off. Errors: 409 `estimate_changed` (carries `estimate_usd`), 409
`footprint_unavailable` (carries `reason`), 409 `brand_already_listed`, `duplicate`, `brand_limit_reached`, 422
`invalid_brand`, 404 for a brand the project does not hold (zero provider calls). Under `all`, the overview and
page rows carry volume null (never added across platforms) and `platforms`; a prompt row and the prompt drawer keep
their own `volume` and their one platform in `platforms`, since a prompt belongs to one platform.
Under `all` the overview also returns `source_mix_by_platform` (keys `google` and `chat_gpt`, each shaped like
`source_mix`: own, competitor, third, total, shares) next to the combined `source_mix`; under one platform it is null.
The pages routes return `meta.other_total`: the row count of the other list (`cited-with` when viewing `own`, and the
reverse) for the same platform and brand, whatever the search text, so both sub-tab counts show from one request.
It is null on the prompts routes. The project switch is `site_footprint.enabled` in the
project settings patch; the installation flag is `footprint_enabled` (default on since 2026-12-03; a read still needs the project setting). Schema names are prefixed
`Footprint` because `PageDetail` already existed. Audit actions: `footprint.read_requested`,
`footprint.brand_added`, `footprint.brand_removed`.

## Spend gates

Judged in this order, with no paid call while one is closed: installation flag, project setting, project domain,
brand allowed, market set, market available, budget (`budget.check` with the estimate, at queue time and again at
post time). The reason is returned as `footprint_unavailable.reason`.

## Cost ledger

A cost event is recorded for each call before its answer is used. `submitted_at` and state `posted` are written
before anything is sent, so a read cut short is never sent again. A timeout is recorded as `may_have_been_charged`
and the read is marked failed, which frees the brand's slot. A schema mismatch records at least the request price.
A cost above $5 or an absent cost is treated as unknown, not zero.

## Failed reads

A failed read keeps `failure_kind` (the provider's error kind, `may_have_been_charged`, `ingest_failed` or
`gate_<reason>`). Every failed paid call logs `footprint call failed` with the endpoint, kind, the provider's
`status_code` and its `status_message` (never the payload or credentials). The overview returns `failed_read`
(`kind`, `reason`, `finished_at`, `cost_usd`) when the brand's newest read failed and nothing newer is under way or
done; with no finished read, `state` stays `no_read` and `state_reason` carries the same sentence.

## Schedule

D-7: every brand is read monthly. The own site and every live added brand are queued once a month; a tracked
competitor is never read on a schedule. Each project has a slot day from 1 to 28, taken from its id, and a night
start in its own time zone (as the site crawl does). A project that turns the feature on after its slot day waits for
the next month. The Taskiq tick runs every 60 seconds with a 55 second lock, and only when `footprint_enabled` is
on and credentials exist.

## Costs, estimated and measured

Estimate: $1.632 per read, computed in code as `2 x (4 x 0.10 + 0.001 x (300 + 70 + 36 + 10))`: four calls per
platform at the request price, plus every row the caps allow. It is a ceiling, never a typical size.
Measured: the one real read the design preview was built from cost $1.177 (eventussecurity.com, 82 and 12 answers).
No live call was made in this work; fixtures are synthesised from the documented schema with a cost of $0.104 per
call. Worst case per project and month with the own site and 5 added brands: 6 x $1.632 = $9.79.

## Differences from the plan

- The first-party route returns connection state for the own site only, as planned; no first-party read is built.
- The budget guard counts `collection_runs` only, as the site crawl does.
- `fan_out` is stored as `JSONB(none_as_null=True)` so an absent value is SQL NULL, not JSON null.
- Replays of the two captured reads through ingest match the preview: eventussecurity 82 and 12 answers with
  108,930 and 1,645 volume and 19 pages for Google; cleanstart 9 and 4 answers with 7,710 and 17 volume.

## Spike results

- LLM Mentions contract: `docs/spikes/2026-12-03-llm-mentions-contract.md`. Its "Unconfirmed" list stands: the first
  real read must be compared with the fixtures.
- First party reports: `docs/spikes/2026-12-03-ai-first-party-reports.md`. Search Console: UI export only, and the
  API was rechecked on 2026-12-03 with no AI value found. Bing AI Performance: no documented API or export, outcome
  `unknown` until the owner opens the report in a real account.

## Not verified

- The request body of `search_mentions`. The first production read (2026-12-04) was rejected as `invalid_request`
  on its first paid call. `search_scope` is now sent as a list (`["sources"]`), as the provider's documentation lists it
  for target entities, and one live call on 2026-12-04 (`search_mentions`, Google, India, English, limit 1) was accepted: status 20000, cost $0.101, 1 item of 83 answers. The string form was never tried live, so the array is confirmed as accepted, not as the only form. The other three request types are still unconfirmed live.

- Whether the provider's real answers match the synthesised fixtures in every field.
- The full cross-tenant file was not run as one pass (about 70 minutes); targeted subsets passed and the full
  backend run was done by the coordinator on `develop`.
