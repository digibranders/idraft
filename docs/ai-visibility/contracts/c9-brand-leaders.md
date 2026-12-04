# C9: brand leaders (`GET {P}/ai/brands/leaders`)

The brands the valid answers of a scope name most, or recommend most: the data of the Overview cards
Top mentioned brands and Top recommended brands (owner decision 2026-12-04).

| Query | Meaning |
|---|---|
| `from`, `to` | As `prompts-summary` (project days, default the 28 days to today, at most 92) |
| `filter[engine_code_in]`, `include_branded`, `branded_only`, `filter[country_iso]`, `filter[term]` | The scope filters of `prompts-summary`, unchanged |
| `measure` | `mentions` (default): answers that name a brand. `recommendations`: answers that recommend it |
| `limit` | 1 to 25, default 10 |

Response `{ data: BrandLeader[], meta }`.

`BrandLeader`: `key` (`entity:<id>` or `brand:<key>`), `name`, `kind` (`own`, `competitor`, `watch`, `other`), `entity_id` (null for `other`), `count`, `share` (`count` over `meta.total`, 0 to 1), `rank` (1 is most, over the whole list).

`meta`: `measure`, `total` (the counts of every brand: what the shares are of), `ranked` (brands with a count before the cut), `own` (the own brand with its rank, also when it is outside `data`; its count may be 0), `coverage` (`answers`: the valid answers of the scope; `read`: those an extractor of version 3 (`mentions`) or 4 (`recommendations`) derived).

## Where the counts come from

- Tracked entities (own, competitors): `ai.entity_mentions`, current rows with a `mention_order` (the share of voice set), over valid current answers; `recommendations` counts `is_recommended = true`.
- Every other brand: `ai.observation_brands` (names no tracked entity claims, found by `idraft.extraction.brand_discovery`), `is_current` rows. A name counts when a list rule found it in at least one answer, or when at least 3 answers over at least 2 prompts name it (`brand_leaders.MIN_ANSWERS`, `MIN_PROMPTS`). A name that starts with another supported name and a word joins it (`hubspot crm` into `hubspot`).
- The scope's answers are those of `summary_repository.scope_facts`, the same rows `prompts-summary` reads; Google AI Overview answers count when `filter[engine_code_in]` names `google_ai_overview`.

## Known limits

- Answers derived by an older extractor have no names beyond the tracked ones, and no verdict for brands (null counts as not recommended). `meta.coverage` says how many are read; `rederive-facts` fills the rest.
- Names are found by rules and are noisy (people, places); the support rule and an ignore list reduce it, they do not remove it. Recommendation is rule based as well.
- Counts of merged names add the answers of each, so an answer that names both `hubspot` and `hubspot crm` counts twice.
