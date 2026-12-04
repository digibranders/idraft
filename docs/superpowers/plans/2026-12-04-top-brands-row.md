# AI visibility: the "top 10" row (mentioned brands, cited domains, recommended brands)

> **For agentic workers:** build slice by slice, one task at a time, tests first, a Sonnet review after each task (never Opus or Fable for builders or reviewers). Targeted tests only, one worker. Steps use checkbox syntax.

**Goal:** One row of three cards on the AI visibility Overview, each a top 10 in the same pill-bar style: Top mentioned brands, Top cited domains, Top recommended brands. The first and third rank every brand the answers name, not only the tracked competitors.

**Owner decisions (2026-12-04):**
- Names: **Top mentioned brands**, **Top cited domains**, **Top recommended brands** (mentions and recommendations are of brand names, citations are of domains).
- The percent is a **share of the total**: a brand's share of all brand mentions, a domain's share of all citation units, a brand's share of all recommendations.
- Bars: one pill style on all three. **Your brand blue, tracked competitors in their stored colours, everything else a neutral pill.**
- Top 10 on each, all three in one row (width `third`).
- A rename renames everything: catalog keys, files, components, message keys, tests, docs. No old name left behind except in the migration that moves stored layouts.
- Still standing from 2026-12-03: no Other row; your own row is added under the ten with its true rank when you are outside them; the headline tile "Share of voice" stays tracked-only.

**What exists (read on origin/develop, 2026-12-04):**
- `ai.observation_brands` (migration 0053, extractor version 3): per answer, the brand names no tracked entity claims. New answers get rows on ingest; older answers need `rederive-facts`.
- Recommendation is computed for the own brand only (`own_recommended`). `is_recommended(text, spans, other_spans)` in `backend/src/idraft/extraction/recommendation.py` is already generic over whose spans it is given. `ai.entity_mentions.is_recommended` exists and is never written.
- Web: `ai.share_of_voice` card (`cards/competitors/share-of-voice-card.tsx`, bars `parts/competitor-bars.tsx`) over the tracked set from the prompts summary; `sources.top_domains` card (`cards/sources/top-domains-card.tsx`, bars `parts/domain-bars.tsx`) over `GET ai/sources/domains`.
- Layout documents (`core.layouts.document`, jsonb) store card `type` keys; there is no alias mechanism, so a key rename needs a data migration and a regenerated `backend/src/idraft/api/layouts/catalog.json`.

## Architecture

**One model, three sources.** Every card of the row draws the same thing: ranked rows with a share.

```ts
// apps/web/src/features/ai-overview/cards/leaders/model/leader-rows.ts
export type LeaderKind = 'own' | 'tracked' | 'other';
export interface LeaderRow {
  id: string;            // entity id, brand key or domain
  label: string;
  kind: LeaderKind;
  colorSlot: number | null; // the stored colour of a tracked competitor
  rank: number;          // 1-based, over every row of the read, not only the ten shown
  share: number;         // 0..1 of `total`
  count: number;         // mentions, citation units or recommendations
}
export interface LeaderBoard { rows: LeaderRow[]; own: LeaderRow | null; total: number; ranked: number }
```

- `cards/leaders/leader-card.tsx`: the one card body (frame, pill bars, own row under the ten, Table view, CSV, empty states). The three cards are thin: they read, map to `LeaderBoard`, and pass words.
- `cards/leaders/parts/leader-bars.tsx`: the pill bars, moved out of `competitor-bars.tsx` (which keeps what the other competitor cards use).
- `cards/leaders/top-mentioned-brands-card.tsx` (key `ai.top_mentioned_brands`, replaces `ai.share_of_voice`), `top-cited-domains-card.tsx` (key `ai.top_cited_domains`, replaces `sources.top_domains`), `top-recommended-brands-card.tsx` (key `ai.top_recommended_brands`, new).
- The Share of voice **metric** keeps its name everywhere it is still a metric (headline tile, Share of voice over time, rank card, Competitors page). Only the card goes.

**Backend: one read for brand leaders.**

`GET {P}/ai/brands/leaders?measure=mentions|recommendations&limit=10` plus the scope filters the summary takes (period, engines, group, country, branded). It counts per brand, over valid current answers in scope:
- tracked entities from `ai.entity_mentions` (accepted mentions that are in the share of voice set), 
- other brands from `ai.observation_brands`,
- `mentions`: answers naming the brand; `recommendations`: answers recommending it.

Response: `{ data: [{ key, name, kind, entity_id, count, share, rank }], meta: { total, ranked, own: {...} | null, discovery: { answers_with_discovery, answers } } }`. `discovery` says how many answers of the scope were read by extractor version 3 or later, so the card can say "brands outside your tracked set are counted on N of M answers" until `rederive-facts` has run. Never a silent partial.

**Noise control (other brands only).** A discovered name counts when a `list_lead` rule found it in at least one answer, or when at least 3 answers over at least 2 prompts name it. An ignore list (`_NOT_BRANDS` in `brand_discovery.py`: analyst firms, countries and cities are the first candidates) is tuned from the `rederive-facts --dry-run` output on Eventus. Variants merge on read: a key that starts with another supported key plus a space joins it (`hubspot crm` into `hubspot`).

**Per-brand recommendation (extractor version 4).** `extract_answer_facts` calls `is_recommended` once per brand in the answer (each tracked own or competitor entity, each discovered brand) with the other brands' spans as competitors. Stored in `ai.entity_mentions.is_recommended` (existing column) and a new `ai.observation_brands.is_recommended` (migration 0055). `BrandFact` gains its spans in memory only. `own_recommended` keeps its meaning and value.

## Slices

### Slice 1 (backend): per-brand recommendation
- [ ] `brand_discovery.py`: `BrandFact.spans` (in memory), tests.
- [ ] `ai_facts.py`: `MentionFact.is_recommended`, `BrandFact.is_recommended`, `EXTRACTOR_VERSION = 4`, tests on hand-written answers (own, competitor and discovered brand recommended; a baseline brand not; a negative unit).
- [ ] Migration 0055: `ALTER TABLE ai.observation_brands ADD COLUMN is_recommended boolean` (nullable: rows of version 3 are unknown, never false); Core table; schema test.
- [ ] `insert_mentions`, `insert_brands`, `ai_rederive.py` write it; `rederive-facts` prints "brands recommended"; integration tests in `tests/collectors/test_ai_brands.py`.
- [ ] Review, gates, commit.

### Slice 2 (backend): the leaders read
- [ ] `backend/src/idraft/api/ai/brand_leaders.py` (pure merge, support rule, variant merge, rank, share), unit tests.
- [ ] `brand_leaders_repository.py` (two grouped reads under the summary's scope filters), `brand_leaders_routes.py`, schemas, contract doc `docs/ai-visibility/contracts/c9-brand-leaders.md`, `openapi/v1.json`.
- [ ] API tests: scope filters, own outside the ten, an empty scope, cross-workspace, a project with no discovery yet.
- [ ] Review, gates, commit.

### Slice 3 (web): the row and the rename
- [ ] `pnpm gen:api`; `cards/leaders/` model, bars and card with tests; MSW handler and mock data for the new route.
- [ ] Three cards; delete `share-of-voice-card.tsx` and `top-domains-card.tsx`; rename keys in `lib/layouts/catalog.ts`, presets, skeletons, min heights, export model, e2e support, messages (`aiOverview.leaders.*`), glossary (`docs/glossary/terms.md` first).
- [ ] Default layout: the three at `third` in one row, top 10; presets updated; `pnpm gen:layout-catalog`.
- [ ] Migration 0056: rewrite `cards[].type` in `core.layouts.document` (`ai.share_of_voice` to `ai.top_mentioned_brands`, `sources.top_domains` to `ai.top_cited_domains`), with a test on a stored layout.
- [ ] Design preview: the same row (`apps/web/design-preview`).
- [ ] Check at 1280 by 720 in a browser, light and dark; e2e specs that name the old cards.
- [ ] Review, gates, commit.

### Release and data
- [ ] Owner says release. Then, on the owner's word only: `rederive-facts --project <Eventus> --dry-run` (shows the noise), tune `_NOT_BRANDS`, then a real run so older answers have brands and recommendations.

## Risks said up front
- Rule-based discovery is noisy. On cybersecurity prompts, names like Gartner, RBI or India can outrank real vendors until the ignore list is tuned from real output.
- Recommendation is rule-based too (list position and endorsement cues); it will miss and over-count. Its version is in the derivation, so it can be improved and derived again.
- Until `rederive-facts` runs, the two brand cards cover only answers collected since 2026-12-03, and say so.
- Third width at 1280 px leaves about 300 px per card: long brand names truncate, with the full name in the tooltip and the Table view.
