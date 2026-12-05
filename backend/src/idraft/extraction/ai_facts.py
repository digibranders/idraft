"""Light extraction of one AI answer (docs/13-ai-extraction-engine.md stages 1, 2, 4, 5 and 7, as
slice 1 of AI prompt tracking cuts them).

Given the answer text and its cited sources, the project's alias matcher, its domain resolver and
the role of each tracked entity, this says which sources are own, competitor or third party,
which tracked entities the text names and where, and the observation's fact row. Pure: no
database, no I/O. Offsets are into the text as given, in code points.

A mention the matcher is unsure of is kept as `uncertain` and left out of every rate (doc 13
section 1, principle 4). A domain that is only a markdown link, its target or its host-only text
(ChatGPT's `[www.acme.io](https://www.acme.io/x)` pill), is a citation, not a mention (doc 13
principle 5): both are blanked before matching, offsets unchanged. The link text may hold one
level of brackets (AI Mode's `[[1]](url)`) and the target may sit in `<...>`. Anchor text such
as `[Acme](...)` still counts, and so do an autolink `<https://acme.io>`, a reference definition
`[1]: https://acme.io` and a bare URL, which are domains written in the text. Known limit:
anchor text that looks like a host, `[Node.js](https://nodejs.org)`, is blanked and so is not
counted as a mention of an entity named that way. Another: anchor or image alt text that
repeats a brand name next to prose naming it can count twice in `mention_count`
(`Embee[Embee](url)`); Mentioned and the share of voice set are unaffected, only the
mention-count share.

Mention order and the share of voice set (doc 13 stage 7, doc 16 section 5): only accepted
mentions of own and competitor entities are numbered, by the first offset of their accepted
spans; an uncertain mention and a watched entity get no order and count in no rate. A product
counts as its brand: the matcher already adds the product's spans to its parent (`via_product`),
so the parent takes the product's earlier order, and the product's own row (kept, with no order)
is not a member of the set. A product whose brand is not tracked, or is only watched, counts as
itself. A competitor's product with its own domain rule can split that competitor's citations
across two ids (`competitor_cited`); share of voice is unaffected, it comes from mentions.
Recommendation (stage 9, `recommendation.py`) and sentiment (stage 10, `sentiment.py`) read the
accepted spans of the own brand: `own_recommended` is a plain bool for every answer (an answer that
does not name the brand does not recommend it), `own_sentiment` is None when it is not named.
Prominence beyond the first offset and structured lists are later slices: `had_structured_list`
is always false and no structured rank is derived.
"""

from __future__ import annotations

import re
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Final, Literal

from idraft.extraction.aliases import AliasMatcher, MatchMethod, MatchResult
from idraft.extraction.brand_discovery import BrandFact, discover_brands
from idraft.extraction.domains import DomainResolver, DomainRole, ProjectRole
from idraft.extraction.recommendation import is_recommended
from idraft.extraction.sentiment import Sentiment, classify_sentiment
from idraft.extraction.urls import CanonicalUrl

# 2: stages 9 and 10 (recommendation and sentiment).
# 3: stage 8 (the brand names no tracked entity claims).
# 4: stage 9 for every brand of the answer, not only the own one (`is_recommended` on both facts).
# 5: brand discovery skips places, terms of the field and an agency (`_NOT_BRANDS`).
# 6: brand discovery drops escapes, common words, criteria phrases and image alt text (version 3).
EXTRACTOR_VERSION: Final = 6
# `[text](target "title")`: a markdown link or image. The text may hold one level of brackets
# (AI Mode's `[[1]](url)`), the target may be `<...>`, the title may use either kind of quote.
_LINK: Final = re.compile(
    r"\[(?P<text>(?:[^\[\]\n]|\[[^\[\]\n]*\])*)\]"
    r"\((?P<inner>(?:<[^<>\n]+>|[^)\s]+)(?:\s+(?:\"[^\"]*\"|'[^']*'))?)\)"
)
# A link text that is only a host or a URL: `www.acme.io`, `acme.io/x`, `https://acme.io`.
_HOST_TEXT: Final = re.compile(
    r"(?:https?://)?(?:www\.)?[^\s/.\[\]]+(?:\.[^\s/.\[\]]+)+(?:[/?#]\S*)?"
)
StoredStatus = Literal["accepted", "uncertain"]


@dataclass(frozen=True, slots=True)
class SourceIn:
    url: CanonicalUrl
    raw_url: str
    kind: str
    occurrences: int


@dataclass(frozen=True, slots=True)
class CitationFact:
    index: int  # 1-based, in the provider's order
    url: CanonicalUrl
    raw_url: str
    kind: str
    occurrences: int
    domain_role: DomainRole
    role_entity_id: uuid.UUID | None
    first_char_offset: int | None


@dataclass(frozen=True, slots=True)
class MentionFact:
    entity_id: uuid.UUID
    role: ProjectRole
    mention_count: int
    first_char_offset: int
    # 1 = the first own or competitor entity the text names with an accepted span; None for an
    # uncertain mention, a watched entity and a product (it counts as its brand)
    mention_order: int | None
    prominence: float  # 1 - first offset / text length (doc 16 section 6), four places
    evidence_spans: tuple[tuple[int, int], ...]  # half-open code point ranges
    match_method: MatchMethod
    status: StoredStatus
    confidence: float
    # Whether the answer recommends this brand (stage 9 for every brand, not only the own one);
    # False for an uncertain mention
    is_recommended: bool = False


@dataclass(frozen=True, slots=True)
class ObservationFact:
    is_valid: bool
    own_mentioned: bool
    own_domain_cited: bool
    own_mention_order: int | None
    own_prominence: float | None
    own_recommended: bool
    own_sentiment: Sentiment | None
    own_citation_count: int
    total_citation_count: int
    tracked_entities_mentioned: int
    competitor_mentions: tuple[uuid.UUID, ...]
    competitor_cited: tuple[uuid.UUID, ...]
    had_structured_list: bool


@dataclass(frozen=True, slots=True)
class AnswerFacts:
    citations: tuple[CitationFact, ...]
    mentions: tuple[MentionFact, ...]
    fact: ObservationFact
    brands: tuple[BrandFact, ...]


def extract_answer_facts(
    text: str | None,
    sources: Sequence[SourceIn],
    *,
    matcher: AliasMatcher,
    resolver: DomainResolver,
    roles: Mapping[uuid.UUID, ProjectRole],
    is_valid: bool,
) -> AnswerFacts:
    """The facts of one answer. `roles` holds the entities the project tracks in AI answers;
    a match of any other entity is not kept. Raises `TooManyMatchesError` from the matcher."""
    citations = tuple(_citation(i, source, text, resolver) for i, source in enumerate(sources, 1))
    shown = blank_link_targets(text) if text else ""
    result = matcher.match(shown) if text else None
    mentions = _mentions(text, result, roles) if text and result is not None else ()
    counted = [mention for mention in mentions if mention.mention_order is not None]
    own = [mention for mention in counted if mention.role == "own"]
    competitors = [mention for mention in counted if mention.role == "competitor"]
    first_own = min(own, key=lambda mention: mention.first_char_offset, default=None)
    own_cited = [citation for citation in citations if citation.domain_role == "own"]
    cited_competitors = dict.fromkeys(
        citation.role_entity_id
        for citation in citations
        if citation.domain_role == "competitor"
        and citation.role_entity_id is not None
        and roles.get(citation.role_entity_id) == "competitor"
    )
    own_spans = [span for mention in own for span in mention.evidence_spans]
    # Every span the matcher found for an entity of the project is spoken for: a watched entity's,
    # and the spans it doubted or discarded too (`evidence_spans` keeps only the accepted ones)
    claimed = [
        (span.start, span.end)
        for mention in (result.mentions if result is not None else ())
        if roles.get(mention.entity_id) is not None
        for span in mention.spans
    ]
    brands = discover_brands(shown, claimed) if text else ()
    mentions, brands = _judged(shown, mentions, brands)
    fact = ObservationFact(
        is_valid=is_valid,
        own_mentioned=bool(own),
        own_domain_cited=bool(own_cited),
        own_mention_order=None if first_own is None else first_own.mention_order,
        own_prominence=None if first_own is None else first_own.prominence,
        own_recommended=is_recommended(
            shown,
            own_spans,
            [span for mention in competitors for span in mention.evidence_spans],
        ),
        own_sentiment=classify_sentiment(shown, own_spans),
        own_citation_count=len(own_cited),
        total_citation_count=len(citations),
        tracked_entities_mentioned=len(own) + len(competitors),
        competitor_mentions=tuple(mention.entity_id for mention in competitors),
        competitor_cited=tuple(cited_competitors),
        had_structured_list=False,
    )
    return AnswerFacts(citations=citations, mentions=mentions, fact=fact, brands=brands)


# Answers of this size are not judged brand by brand: the rules scan every unit for every brand, and
# a real answer is a few thousand characters. The own verdict (`own_recommended`) is still made.
_JUDGE_TEXT_MAX: Final = 50_000


def _judged(
    shown: str, mentions: tuple[MentionFact, ...], brands: tuple[BrandFact, ...]
) -> tuple[tuple[MentionFact, ...], tuple[BrandFact, ...]]:
    """Stage 9 for every brand the answer names: each is judged with the spans of the other
    brands as the competitors. Only names that are surely brands compete: the accepted mentions
    of the share of voice set and the names a list rule found. A watched or doubted name, or a
    place a proper noun rule found, does not stop an endorsement. An uncertain mention is not
    judged, and neither is anything in an answer over `_JUDGE_TEXT_MAX` characters."""
    if len(shown) > _JUDGE_TEXT_MAX:
        return mentions, brands
    every = [
        span
        for mention in mentions
        if mention.status == "accepted" and mention.mention_order is not None
        for span in mention.evidence_spans
    ]
    every += [span for brand in brands if brand.rule == "list_lead" for span in brand.spans]

    def others(own: Sequence[tuple[int, int]]) -> list[tuple[int, int]]:
        return [span for span in every if span not in own]

    judged_mentions = tuple(
        replace(
            mention,
            is_recommended=is_recommended(
                shown, mention.evidence_spans, others(mention.evidence_spans)
            ),
        )
        if mention.status == "accepted"
        else mention
        for mention in mentions
    )
    judged_brands = tuple(
        replace(brand, is_recommended=is_recommended(shown, brand.spans, others(brand.spans)))
        for brand in brands
    )
    return judged_mentions, judged_brands


def blank_link_targets(text: str) -> str:
    """The text with each markdown link target, and each link text that is only a host or URL,
    replaced by spaces of the same length."""

    def blank(found: re.Match[str]) -> str:
        shown = found.group("text")
        if _HOST_TEXT.fullmatch(shown):
            shown = " " * len(shown)
        return f"[{shown}]({' ' * len(found.group('inner'))})"

    return _LINK.sub(blank, text)


def _citation(
    index: int, source: SourceIn, text: str | None, resolver: DomainResolver
) -> CitationFact:
    resolution = resolver.resolve_url(source.url)
    offset = None
    if text:
        found = text.find(source.raw_url)
        if found < 0:
            found = text.find(source.url.url)
        offset = found if found >= 0 else None
    return CitationFact(
        index=index,
        url=source.url,
        raw_url=source.raw_url,
        kind=source.kind,
        occurrences=source.occurrences,
        domain_role=resolution.domain_role,
        role_entity_id=resolution.entity_id,
        first_char_offset=offset,
    )


def _mentions(
    text: str, result: MatchResult, roles: Mapping[uuid.UUID, ProjectRole]
) -> tuple[MentionFact, ...]:
    # Products whose own or competitor brand carries their spans: they count as that brand.
    as_brand = {
        span.via_entity_id
        for mention in result.mentions
        if roles.get(mention.entity_id) in ("own", "competitor")
        for span in mention.spans
        if span.via_entity_id is not None
    }
    drafts = []
    for mention in result.mentions:
        role = roles.get(mention.entity_id)
        if role is None or mention.status == "discarded":
            continue
        # An accepted mention keeps its accepted spans; an uncertain one has no other kind.
        spans = [span for span in mention.spans if span.status == mention.status]
        best = max(spans, key=lambda span: span.score)
        drafts.append((mention, role, spans, best))
    drafts.sort(key=lambda draft: (draft[2][0].start, str(draft[0].entity_id)))
    length = len(text)
    order = 0
    found = []
    for mention, role, spans, best in drafts:
        first = spans[0].start
        status: StoredStatus = "accepted" if mention.status == "accepted" else "uncertain"
        in_set = status == "accepted" and role != "watch" and mention.entity_id not in as_brand
        if in_set:
            order += 1
        found.append(
            MentionFact(
                entity_id=mention.entity_id,
                role=role,
                mention_count=len(spans),
                first_char_offset=first,
                mention_order=order if in_set else None,
                prominence=round(1 - first / length, 4),
                evidence_spans=tuple((span.start, span.end) for span in spans),
                match_method=best.match_method,
                status=status,
                confidence=round(mention.confidence, 3),
            )
        )
    return tuple(found)
