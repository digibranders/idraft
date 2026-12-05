"""Untracked brand discovery in one AI answer (docs/13-ai-extraction-engine.md stage 8, text rules).

Pure: `shown` is the answer with its link targets already blanked (`blank_link_targets`), and
`claimed` holds the half-open code point spans that tracked entities matched, so a tracked brand
is never found a second time here.

Two rules, the most precise first:

- `list_lead`: the lead of a list item, as bold text, as link text, or as a short Title Case run
  before a colon or a dash (`1. **HubSpot**: ...`, `- [Zoho CRM](...) - ...`, `* Pipedrive: ...`),
  or the name in a numbered heading (`### 1. HubSpot`).
- `proper_noun`: a run of capitalised words inside a sentence (`Salesforce`, `Monday.com`), not
  the first word of a sentence. This is noisy (people and places look the same), so the reader
  decides how much support a name needs before it counts.

Nothing here knows a brand list: a name is a brand when the answer presents it like one, and the
generic words in `_STOP`, `_GENERIC_HEAD` and `_GENERIC_TAIL` are data to tune against real answers.
Known limits, on purpose for V1: a product and its brand are two names (`HubSpot CRM` and
`HubSpot`), a plain list item with no colon or dash (`4. Basecamp`) is not found, and a name whose
first letter is not Latin is not found.
"""

from __future__ import annotations

import re
import unicodedata
from bisect import bisect_left
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Final, Literal, NamedTuple

# 1: list lead and proper noun rules. 2: `_NOT_BRANDS` (places, terms of the field, an agency).
# 3: no backslash escape or number in a name; a word the answer also writes in lower case, a phrase
# with a lower case word and the alt text of an image are not brands; `managed.sa` keeps its dot.
DISCOVERY_VERSION: Final = 3
MAX_BRANDS_PER_ANSWER: Final = 40
_MIN_KEY: Final = 2
_MAX_KEY: Final = 60
# The longest display name `ai.observation_brands` keeps (migration 0053).
_MAX_NAME: Final = 80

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
    strengths strength weaknesses weakness limitations limitation compare capabilities capability
    many most some while both other several consider pick select today currently typically
    often usually generally
    avoid unlike like despite although because since after before during between within across
    among per via without instead rather whereas meanwhile similarly likewise additionally
    alternatively specifically notably importantly ultimately check look make ensure prefer opt
    review see start begin focus expect remember keep get find take add build run set test read
    plan contact book request ask try
    service strong total
    verdict faq faqs usage use cases case integrations integration support security performance
    reviews review rating ratings ease setup a an the and or but if so for to of in on at by with
    from this that these those it its they their we you i your our my yes no not also however
    therefore additionally finally first second third next then monday tuesday wednesday thursday
    friday saturday sunday january february march april may june july august september october
    november december
    """.split()  # noqa: SIM905
)
# A name that starts with one of these is a label or a feature, whatever follows it.
_GENERIC_HEAD: Final = frozenset(
    """
    pros cons why how what free key customer mobile choosing choose getting our your try use
    """.split()  # noqa: SIM905
)
# A name that ends with one of these is a feature (`Customer Support`, `Mobile App`).
_GENERIC_TAIL: Final = frozenset(
    """
    support trial available app apps access plan plans tier tiers features pricing integrations
    reporting automation driven powered based enabled center centers centre centres
    providers provider
    """.split()  # noqa: SIM905
)
# Whole names (as `brand_key` writes them) that answers present like a brand and are not one, found
# on the real answers of a project (Eventus Security, 2026-12-04): places and nationalities, terms
# of the field and labels of a list, a national agency, and the bare name of a group (`Tata`: its
# companies are the vendors). A name that merely holds one of these words (`Tata Communications`,
# `Response Force Security`) is not affected.
_NOT_BRANDS: Final = frozenset(
    name.strip()
    for name in """
    india|indian|asia|bengaluru|bangalore|mumbai|delhi|new delhi|chennai|hyderabad|pune|kolkata
    |gurgaon|gurugram|noida|united states|united kingdom
    |highlight|highlights|response|responses
    |managed detection|managed detection and response|mdr|mssp|mssps|managed soc|soc|siem|edr|xdr
    |security operations center|security operations centre|soc as a service
    |cert in
    |tata
    |pci dss|pci|hipaa|gdpr|dpdp act|dpdp|dpdpa|irdai|rbi|sebi|nist|soc 2
    |financial services|banking|bfsi|healthcare
    |compliance|recovery|ownership|references|technology|sla
    |incident response|digital forensics|dfir|insurance|enterprise|retail|government|telecom
    |indian bfsi|reserve bank|reserve bank of india|swift|saas|paas|iaas
    |tier 1|big four|evaluation criteria
    """.replace("\n", "").split("|")
)
_DOMAIN = r"\.(?:com|io|ai|net|org|co|app|dev)\b"
_TRANSLIT: Final = str.maketrans(
    {"\u00f8": "o", "\u0111": "d", "\u0142": "l", "\u00e6": "ae", "\u00df": "ss"}
)

_INITIAL = r"[A-Z\u00c0-\u00d6\u00d8-\u00de]"
_NAME = rf"{_INITIAL}[\w&.'+-]*(?:[ ][A-Z0-9\u00c0-\u00d6\u00d8-\u00de][\w&.'+-]*){{0,3}}"
_BOLD = re.compile(r"(?:\*\*|__)(?P<name>[^*_\n]{2,70}?)(?:\*\*|__)")
_LINK_TEXT = re.compile(r"\[(?P<name>[^\[\]\n]{2,70})\]\(\s*[^)]*\)")
# A list item, or a numbered heading (`### 1. HubSpot`): the lead of an item names the brand.
_ITEM = re.compile(
    r"^[ \t]*(?P<marker>[-*\u2022+]|\d{1,2}[.)]|\#{1,6}[ \t]+\d{1,2}[.)])[ \t]+(?P<rest>\S.*)$",
    re.MULTILINE,
)
_SPLIT_LEAD = re.compile(r"\s*[:\u2013\u2014]\s*|\s+-\s+")
# A numbered line that is only bold text (`**1\. Tata Consultancy Services (TCS)**`): a heading
_BOLD_HEADING = re.compile(
    r"^[ \t]*(?:\#{1,6}[ \t]+)?\*\*\d{1,2}\\?[.)][ \t]+(?P<name>[^*\n]{2,70}?)\*\*[ \t]*$",
    re.MULTILINE,
)
# A short Title Case run at the start of an item, ended by a colon or a dash.
_PLAIN_LEAD = re.compile(rf"^(?P<name>{_NAME})[ ]*(?::|\u2013|\u2014|[ ]-[ ])")
# The name of a numbered heading: the whole heading, or what comes before a colon or a dash.
_HEADING_LEAD = re.compile(rf"^(?P<name>{_NAME})[ ]*(?::|\u2013|\u2014|[ ]-[ ]|$)")
_WORD = rf"{_INITIAL}[\w&'+-]*(?:\.[A-Za-z][\w-]*)*"
_PROPER = re.compile(rf"\b{_WORD}(?:[ ]{_WORD}){{0,3}}")
# What ends a sentence or a label: a full stop, a colon, a dash, a bold or table mark, a symbol.
_BOUNDARY = r"[.!?:;|*_>#\u2013\u2014\u2190-\u2bff\U0001f000-\U0001faff-]"
_SENTENCE_END = re.compile(rf"{_BOUNDARY}[\"')\]]*\s+$|\n\s*(?:[-*\u2022+]|\d{{1,2}}[.)])?\s*$")
_PAREN = re.compile(r"\s*[(\[].*$")
# A number the bold text carries in front of the name (`**3\. Deloitte Cyber**`)
_NUMBER = re.compile(r"^\d{1,2}\\?[.)]\s+")
# The alt text of an image says what the picture shows, not a brand
_IMAGE_ALT = re.compile(r"!\[[^\]\n]*\]")
# A plural acronym (`SLAs`, `NBFC's`) or one as a service (`SOCaaS`); `HCLTech` is neither
_ACRONYM_FORM = re.compile(r"^(?:[A-Z]{2,}['\u2019]?s|[A-Z]{2,}[a-z]{1,3}[A-Z]{1,3})$")
# A small number after a name makes it a numbered label (`Unit 42`, `Step 3`); a year is not one
_NUMBER_AFTER = re.compile(r" \d{1,2}\b")
# A run of lower case words that stands alone: not part of a domain (`wipro.com`), a path
# (`crowdstrike.com/services`), an address or a handle (`info@sophos.com`, `@wipro`) or a compound
# (`wipro-style`), where the word is not the answer writing it as a word
_LOWER_RUN = re.compile(r"(?<![\w@\uff20/\\.:#-])[a-z]+(?: [a-z]+)*(?![\w@\uff20/\\-]|[.:]\w)")
# The word that ends many company names; alone it is the rest of a name cut at a sentence start
_COMPANY_SUFFIX: Final = frozenset(
    {"technologies", "technology", "communications", "enterprise", "enterprises", "security"}
    | {"networks", "systems", "solutions", "services", "labs", "group", "software", "consulting"}
)
# Lower case words inside a name (`Bank of America`)
_LINKING: Final = frozenset(
    {"of", "and", "the", "for", "by", "in", "on", "at", "to", "a", "an"}
    | {"de", "du", "la", "le", "van", "von", "der", "di", "del", "y", "e"}
)


@dataclass(frozen=True, slots=True)
class BrandFact:
    brand_key: str
    display_name: str
    mention_count: int
    first_char_offset: int
    rule: DiscoveryRule
    # Every place the name is shown, as half-open code point ranges: the recommendation rules
    # read them, and they are not stored.
    spans: tuple[tuple[int, int], ...] = ()
    # Whether the answer recommends the brand; set by `extract_answer_facts`, which has the text.
    is_recommended: bool = False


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
    folded = re.sub("[\u2122\u00ae\u00a9'\u2019]", "", folded).translate(_TRANSLIT)
    # `hubspot.com/pricing` is `hubspot`; `monday.com` is a brand though `monday` alone is a weekday
    domain_form = re.search(_DOMAIN, folded) is not None
    if domain_form:
        folded = folded.split("/")[0]
    # A dot inside a token stays (`managed.sa` is a name of its own, its `sa` no legal suffix)
    tokens = [
        token
        for token in (
            raw.strip(".") for raw in re.split(r"[^\w&+.]+|_+", re.sub(_DOMAIN, "", folded))
        )
        if token
    ]
    while tokens and tokens[0] == "the":
        tokens.pop(0)
    while tokens and tokens[-1] in _LEGAL:
        tokens.pop()
    key = " ".join(tokens)
    if not _MIN_KEY <= len(key) <= _MAX_KEY or key.isdigit():
        return None
    if not domain_form and all(token in _STOP for token in tokens):
        return None
    if tokens[0] in _GENERIC_HEAD or tokens[-1] in _GENERIC_TAIL or key in _NOT_BRANDS:
        return None
    return key


def _clean(name: str) -> str:
    # A backslash is a markdown escape the model left in bold or link text (`**Wipro\:**`)
    return _NUMBER.sub("", _PAREN.sub("", name)).strip(" \t:.-\u2013\u2014*_`\"'\\")


def _is_acronym_form(name: str) -> bool:
    """`SLAs`, `NBFC's`, `SOCaaS`: the plural of an acronym or an acronym as a service."""
    return _ACRONYM_FORM.match(name) is not None


def _is_phrase(name: str) -> bool:
    """`Incident response`, `24x7 emergency response`: a lower case word after the first is a
    phrase of the answer, a criterion or a label, not a name (`Bank of America` has its linking
    word)."""
    return any(word[0].islower() and word not in _LINKING for word in name.split()[1:])


def _usable(name: str) -> bool:
    return brand_key(_clean(name)) is not None


class _Spans:
    """Half-open spans merged once, so asking whether a range touches any of them is a binary
    search and not a scan of every span (an answer can hold thousands of list items)."""

    def __init__(self, spans: Sequence[tuple[int, int]]) -> None:
        merged: list[list[int]] = []
        for start, end in sorted(spans):
            if merged and start < merged[-1][1]:
                merged[-1][1] = max(merged[-1][1], end)
            else:
                merged.append([start, end])
        self._starts = [start for start, _ in merged]
        self._ends = [end for _, end in merged]

    def touches(self, start: int, end: int) -> bool:
        # Only the last merged span that starts before `end` can reach back past `start`
        index = bisect_left(self._starts, end) - 1
        return index >= 0 and self._ends[index] > start


def _bold_lead(group: str, start: int) -> _Candidate:
    """`**Pipedrive: best for small teams**` leads with the part before the colon or a dash; when
    that part is a label (`**Best Overall: Asana**`) the name after it leads instead."""
    parts = _SPLIT_LEAD.split(group, maxsplit=1)
    if len(parts) == 2 and parts[1].strip() and not _usable(parts[0]):
        offset = start + group.index(parts[1], len(parts[0]))
        return _Candidate("list_lead", parts[1], offset, offset + len(parts[1]))
    return _Candidate("list_lead", parts[0], start, start + len(parts[0]))


def _list_leads(text: str) -> list[_Candidate]:
    found: list[_Candidate] = [
        _Candidate("list_lead", m.group("name"), m.start("name"), m.end("name"))
        for m in _BOLD_HEADING.finditer(text)
    ]
    for item in _ITEM.finditer(text):
        rest = item.group("rest")
        base = item.start("rest")
        lead = _BOLD.search(rest[:90]) or _LINK_TEXT.search(rest[:90])
        if lead is not None:
            found.append(_bold_lead(lead.group("name"), base + lead.start("name")))
            continue
        heading = item.group("marker").startswith("#")
        plain = (_HEADING_LEAD if heading else _PLAIN_LEAD).match(rest)
        if plain is not None:
            start = base + plain.start("name")
            found.append(
                _Candidate("list_lead", plain.group("name"), start, base + plain.end("name"))
            )
    return found


def _starts_sentence(text: str, start: int) -> bool:
    return start == 0 or _SENTENCE_END.search(text[max(0, start - 4) : start]) is not None


def _lowercase_phrases(text: str) -> frozenset[str]:
    """Every run of one to four words the answer writes in lower case: a name the answer also
    writes that way (`incident response`, `cyber`) is a common phrase, not a brand."""
    found: set[str] = set()
    for run in _LOWER_RUN.finditer(text):
        words = run.group().split(" ")
        for start in range(len(words)):
            for end in range(start + 1, min(start + 4, len(words)) + 1):
                found.add(" ".join(words[start:end]))
    return frozenset(found)


def _is_term(word: str) -> bool:
    """`CRM`, `API`, `SEO`: a short all-capitals word in running text is a term, not a brand."""
    return word.isupper() and len(word) <= 4


def _proper_nouns(text: str, common: frozenset[str]) -> list[_Candidate]:
    """`common` holds the words the answer writes in lower case, with `_STOP`: the first word of a
    sentence is dropped when it is one of them (`Today Wipro`, `Choose Wipro`), and kept when it is
    not (`Tata Communications`, `Palo Alto Networks`), because then it belongs to the name."""
    found: list[_Candidate] = []
    for match in _PROPER.finditer(text):
        run = match.group()
        if _is_term(run):
            continue
        if not _starts_sentence(text, match.start()):
            found.append(_Candidate("proper_noun", run, match.start(), match.end()))
            continue
        first, _, rest = run.partition(" ")
        if rest and _is_term(rest):
            continue
        if rest and first.casefold() not in common:
            found.append(_Candidate("proper_noun", run, match.start(), match.end()))
            continue
        # A common first word is capitalised anyway: it says nothing. A lone suffix
        # (`Technologies` of `Cloud Technologies`) is the rest of a company, not one
        if rest and not _is_term(rest) and rest.casefold() not in _COMPANY_SUFFIX:
            found.append(
                _Candidate("proper_noun", rest, match.start() + len(first) + 1, match.end())
            )
    return found


def discover_brands(shown: str, claimed: Sequence[tuple[int, int]]) -> tuple[BrandFact, ...]:
    """The brand names `shown` presents that no tracked entity claimed, one fact per brand, in
    order of first appearance, at most `MAX_BRANDS_PER_ANSWER`. The list rule fills the cap first,
    so noise in the running text cannot push a listed brand out."""
    leads = _list_leads(shown)
    lead_spans = _Spans([(lead.start, lead.end) for lead in leads])
    claimed_spans = _Spans([*claimed, *(m.span() for m in _IMAGE_ALT.finditer(shown))])
    lowercase = _lowercase_phrases(shown)
    common = _STOP | _GENERIC_HEAD | lowercase
    # A name the list rule found is not counted again by the proper noun rule
    candidates = leads + [
        noun
        for noun in _proper_nouns(shown, common)
        if not lead_spans.touches(noun.start, noun.end)
    ]
    found: dict[str, BrandFact] = {}
    for candidate in sorted(candidates, key=lambda c: (_RANK[c.rule], c.start)):
        name = _clean(candidate.raw)
        key = brand_key(name)
        # The key can be longer than the name shown (`Æ` is "ae"): the table keeps names of
        # at least `_MIN_KEY` characters, so a shorter one is never a brand
        if key is None or len(name) < _MIN_KEY:
            continue
        # `Cyber` or `Incident Response`, when the same answer also says "cyber" or "incident
        # response" in lower case, is a word of the field or a label, not a brand
        if (
            _is_phrase(name)
            or _is_acronym_form(name)
            or (
                name.replace(" ", "").isalpha()
                and name.casefold() in lowercase
                # One word is told from a vendor that is also a word (Expel, Notion, Slack) only
                # in running text: a list lead presents it as an item, so it stays
                and (" " in name or candidate.rule == "proper_noun")
            )
        ):
            continue
        # `Unit 42` is cut at its digit by the word rule; what is left is not the name
        if candidate.rule == "proper_noun" and _NUMBER_AFTER.match(shown, candidate.end):
            continue
        # The offset is where the name shown starts, after anything `_clean` trimmed
        start = candidate.start + candidate.raw.index(name)
        if claimed_spans.touches(start, start + len(name)):
            continue
        kept = found.get(key)
        if kept is None:
            if len(found) < MAX_BRANDS_PER_ANSWER:
                span = (start, start + len(name))
                found[key] = BrandFact(
                    key, name[:_MAX_NAME], 1, start, candidate.rule, spans=(span,)
                )
            continue
        found[key] = BrandFact(
            key,
            kept.display_name,
            kept.mention_count + 1,
            min(kept.first_char_offset, start),
            kept.rule,
            spans=(*kept.spans, (start, start + len(name))),
        )
    return tuple(sorted(found.values(), key=lambda fact: fact.first_char_offset))
