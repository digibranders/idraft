"""Untracked brand discovery in one AI answer (docs/13-ai-extraction-engine.md stage 8, text rules).

Pure: `shown` is the answer with its link targets already blanked (`blank_link_targets`), and
`claimed` holds the half-open code point spans that tracked entities matched, so a tracked brand
is never found a second time here.

Two rules, the most precise first:

- `list_lead`: the lead of a list item, as bold text, as link text, or as a short Title Case run
  before a colon or a dash (`1. **HubSpot**: ...`, `- [Zoho CRM](...) - ...`, `* Pipedrive: ...`).
- `proper_noun`: a run of capitalised words inside a sentence (`Salesforce`, `Monday.com`), not
  the first word of a sentence. This is noisy (people and places look the same), so the reader
  decides how much support a name needs before it counts.

Nothing here knows a brand list: a name is a brand when the answer presents it like one.
Known limits, on purpose for V1: a product and its brand are two names (`HubSpot CRM` and
`HubSpot`), and a name in a list a rule does not recognise is not found.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Final, Literal, NamedTuple

# 1: list lead and proper noun rules.
DISCOVERY_VERSION: Final = 1
MAX_BRANDS_PER_ANSWER: Final = 40
_MIN_KEY: Final = 2
_MAX_KEY: Final = 60

DiscoveryRule = Literal["list_lead", "proper_noun"]
_RANK: Final[dict[DiscoveryRule, int]] = {"list_lead": 0, "proper_noun": 1}

_LEGAL: Final = frozenset(
    {"inc", "llc", "ltd", "corp", "corporation", "co", "gmbh", "plc", "limited", "ag", "sa", "bv"}
)
# Words an answer puts at the head of a list item or a sentence that are not a brand.
_STOP: Final = frozenset(
    """
    pros cons features feature pricing price prices overview summary note notes conclusion
    introduction why how what when where which who step steps option options tip tips example
    examples cost costs benefits benefit drawbacks advantages disadvantages considerations
    consideration recommendation recommendations comparison comparisons alternatives alternative
    key takeaways takeaway final thoughts bottom line top picks pick best better good great overall
    verdict faq faqs usage use cases case integrations integration support security performance
    reviews review rating ratings ease setup a an the and or but if so for to of in on at by with
    from this that these those it its they their we you i your our my yes no not also however
    therefore additionally finally first second third next then monday tuesday wednesday thursday
    friday saturday sunday january february march april may june july august september october
    november december
    """.split()  # noqa: SIM905 (one word per token keeps a long list readable)
)
_DOMAIN = r"\.(?:com|io|ai|net|org|co|app|dev)\b"

_BOLD = re.compile(r"(?:\*\*|__)(?P<name>[^*_\n]{2,70}?)(?:\*\*|__)")
_LINK_TEXT = re.compile(r"\[(?P<name>[^\[\]\n]{2,70})\]\(\s*[^)]*\)")
_ITEM = re.compile(r"^[ \t]*(?:[-*\u2022+]|\d{1,2}[.)])[ \t]+(?P<rest>\S.*)$", re.MULTILINE)
_SPLIT_LEAD = re.compile(r"\s*[:\u2013\u2014]\s*|\s+-\s+")
# A short Title Case run at the start of an item, ended by a colon or a dash.
_PLAIN_LEAD = re.compile(
    r"^(?P<name>[A-Z][\w&.'+-]*(?:[ ][A-Z0-9][\w&.'+-]*){0,3})[ ]*(?::|\u2013|\u2014|[ ]-[ ])"
)
_WORD = r"[A-Z][\w&'+-]*(?:\.[A-Za-z][\w-]*)*"
_CONNECTOR = r"(?:of|de|&)"
_PROPER = re.compile(rf"\b{_WORD}(?:[ ](?:{_CONNECTOR}[ ])?{_WORD}){{0,3}}")
_SENTENCE_END = re.compile(
    r"[.!?:\u2013\u2014-][\"')\]]*\s+$|\n\s*(?:[-*\u2022+]|\d{1,2}[.)])?\s*$"
)
_PAREN = re.compile(r"\s*[(\[].*$")


@dataclass(frozen=True, slots=True)
class BrandFact:
    brand_key: str
    display_name: str
    mention_count: int
    first_char_offset: int
    rule: DiscoveryRule


class _Candidate(NamedTuple):
    rule: DiscoveryRule
    raw: str
    start: int
    end: int


def brand_key(name: str) -> str | None:
    """The identity of a brand name across answers: case, accents, punctuation, a legal suffix and
    a leading "the" do not matter. `None` when what is left cannot be a brand."""
    folded = unicodedata.normalize("NFD", name)
    folded = "".join(ch for ch in folded if not unicodedata.combining(ch)).casefold()
    folded = re.sub("[\u2122\u00ae\u00a9]", "", folded)
    # `hubspot.com` is `hubspot`; `monday.com` is a brand though `monday` alone is a weekday
    domain_form = re.search(_DOMAIN, folded) is not None
    tokens = [token for token in re.split(r"[^0-9a-z&+]+", re.sub(_DOMAIN, "", folded)) if token]
    while tokens and tokens[0] == "the":
        tokens.pop(0)
    while tokens and tokens[-1] in _LEGAL:
        tokens.pop()
    key = " ".join(tokens)
    if not _MIN_KEY <= len(key) <= _MAX_KEY or key.isdigit():
        return None
    if not domain_form and all(token in _STOP for token in tokens):
        return None
    return key


def _clean(name: str) -> str:
    return _PAREN.sub("", name).strip(" \t:.-\u2013\u2014*_`\"'")


def _overlaps(start: int, end: int, spans: Sequence[tuple[int, int]]) -> bool:
    return any(start < other_end and other_start < end for other_start, other_end in spans)


def _list_leads(text: str) -> list[_Candidate]:
    found: list[_Candidate] = []
    for item in _ITEM.finditer(text):
        rest = item.group("rest")
        base = item.start("rest")
        lead = _BOLD.search(rest[:90]) or _LINK_TEXT.search(rest[:90])
        if lead is not None:
            # `**Pipedrive: best for small teams**` leads with the part before the colon or dash
            name = _SPLIT_LEAD.split(lead.group("name"), maxsplit=1)[0]
            found.append(
                _Candidate("list_lead", name, base + lead.start("name"), base + lead.end("name"))
            )
            continue
        plain = _PLAIN_LEAD.match(rest)
        if plain is not None:
            found.append(
                _Candidate(
                    "list_lead",
                    plain.group("name"),
                    base + plain.start("name"),
                    base + plain.end("name"),
                )
            )
    return found


def _starts_sentence(text: str, start: int) -> bool:
    return start == 0 or _SENTENCE_END.search(text[max(0, start - 4) : start]) is not None


def _proper_nouns(text: str) -> list[_Candidate]:
    found: list[_Candidate] = []
    for match in _PROPER.finditer(text):
        run = match.group()
        # `CRM`, `API`, `SEO`: a short all-capitals word in running text is a term, not a brand
        if run.isupper() and len(run) <= 4:
            continue
        if not _starts_sentence(text, match.start()):
            found.append(_Candidate("proper_noun", run, match.start(), match.end()))
            continue
        # The first word of a sentence or a line is capitalised anyway: it says nothing
        first, _, rest = run.partition(" ")
        if rest:
            found.append(
                _Candidate("proper_noun", rest, match.start() + len(first) + 1, match.end())
            )
    return found


def discover_brands(shown: str, claimed: Sequence[tuple[int, int]]) -> tuple[BrandFact, ...]:
    """The brand names `shown` presents that no tracked entity claimed, one fact per brand, in
    order of first appearance, at most `MAX_BRANDS_PER_ANSWER`."""
    leads = _list_leads(shown)
    lead_spans = [(lead.start, lead.end) for lead in leads]
    # A name the list rule found is not counted again by the proper noun rule
    candidates = leads + [
        noun for noun in _proper_nouns(shown) if not _overlaps(noun.start, noun.end, lead_spans)
    ]
    found: dict[str, BrandFact] = {}
    for candidate in sorted(candidates, key=lambda c: (c.start, _RANK[c.rule])):
        name = _clean(candidate.raw)
        key = brand_key(name)
        if key is None or _overlaps(candidate.start, candidate.end, claimed):
            continue
        kept = found.get(key)
        if kept is None:
            if len(found) < MAX_BRANDS_PER_ANSWER:
                found[key] = BrandFact(key, name, 1, candidate.start, candidate.rule)
            continue
        best = kept.rule if _RANK[kept.rule] <= _RANK[candidate.rule] else candidate.rule
        found[key] = BrandFact(
            key, kept.display_name, kept.mention_count + 1, kept.first_char_offset, best
        )
    return tuple(sorted(found.values(), key=lambda fact: fact.first_char_offset))
