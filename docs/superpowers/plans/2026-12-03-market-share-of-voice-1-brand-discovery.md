# Market share of voice, plan 1: brand discovery in AI answers (backend) Implementation Plan

> **Status (2026-12-03): built and reviewed on branch `backend/brand-discovery`, not merged, not released.** The code blocks below are the first version; where the branch differs (final brand rules, the claimed spans of all matcher spans, `AI_ANALYZE_TABLES`, one character names) the branch is the truth. The review fixes are in the commit messages.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every AI answer stored for a project also records the brand names it presents that no tracked entity claimed, so a later plan can compute a share of voice over the whole market and not only over the tracked competitors.

**Architecture:** A new pure module finds brand names in the answer text with two rules (list lead, proper noun) and skips every span a tracked entity already matched. `extract_answer_facts` returns them as `AnswerFacts.brands` and `EXTRACTOR_VERSION` goes to 3, so the existing `rederive-facts` command fills history from the answer text already in `ai.observations` (no provider call). A new partitioned table `ai.observation_brands` keeps them per answer under a derivation, exactly as `ai.entity_mentions` does, so every scope the Overview already filters by (period, platform, group, country) works later without a new aggregate.

**Tech Stack:** Python 3.13, SQLAlchemy Core, Alembic migrations, PostgreSQL (partitioned tables, row-level security), pytest with Testcontainers, `uv`.

**Decisions this plan follows (owner, 2026-12-03):**
- The Overview Share of voice card will be a share of brand **mentions** over every brand the answers name, top 10 only, no Other row. The own brand is marked in the list; if it is outside the top 10 its row is added below with its true rank. Tracked competitors are marked.
- The headline tile "Share of voice" stays tracked-only.
- Backend first, in its own worktree, one reviewed slice at a time. The web card follows in plan 3.

**What this plan does not do:** no API route, no web change, no merge of product variants (`HubSpot CRM` and `HubSpot` stay two names), no "track as competitor" action, no model call. Those are plans 2 and 3 (outline at the end).

**Worktree:** `/Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/brand-discovery`, branch `backend/brand-discovery`, cut from `origin/develop`. Run backend commands from its `backend/` folder. Machine load rule: targeted tests only, one worker (`-n 0 --no-cov`), no full suite; the release script runs the full gate.

**Docker (needed by the database tests):**

```bash
colima status || colima start --cpu 10 --memory 16
export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock" TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock
```

## File structure

| File | Responsibility |
|---|---|
| `backend/src/idraft/extraction/brand_discovery.py` (create) | Pure rules: `brand_key`, `discover_brands`, `BrandFact`, `DISCOVERY_VERSION` |
| `backend/tests/extraction/test_brand_discovery.py` (create) | The rules on hand-written answers |
| `backend/src/idraft/extraction/ai_facts.py` (modify) | `AnswerFacts.brands`, `EXTRACTOR_VERSION = 3` |
| `backend/tests/extraction/test_ai_facts.py` (modify) | Brands come out of `extract_answer_facts`, tracked names do not |
| `backend/src/idraft/db/migrations/versions/0053_observation_brands.py` (create) | The table, its index, partition registration, row-level security, grants |
| `backend/src/idraft/db/tables.py` (modify) | `ai_observation_brands` Core table |
| `backend/tests/db/test_tables.py`, `test_grants.py`, `support.py`, `test_maintenance.py`, `test_ai_schema.py`, `backend/tests/security/test_cross_tenant.py` (modify) | The lists that must name every table |
| `backend/src/idraft/collectors/ai_answer_rows.py` (modify) | `insert_brands` |
| `backend/src/idraft/collectors/ai_prompt_ingest.py`, `ai_overview_ingest.py` (modify) | Call `insert_brands` after `insert_mentions` |
| `backend/src/idraft/collectors/ai_rederive.py` (modify) | Replace the brands of a stale answer; report them |
| `backend/src/idraft/cli.py` (modify) | `rederive-facts` prints the brand counts |
| `backend/tests/collectors/test_ai_brands.py` (create) | Ingest writes the brands, rederive replaces them, a dry run writes nothing |
| `docs/13-ai-extraction-engine.md` (modify) | Stage 8 says what V1 stores |

---

### Task 1: The discovery rules (pure)

Both files below were written and run before this plan (21 tests, ruff, ruff format and `mypy --strict` clean at line length 100). Create them exactly as shown.

**Files:**
- Create: `backend/src/idraft/extraction/brand_discovery.py`
- Create: `backend/tests/extraction/test_brand_discovery.py`

- [ ] **Step 1: Write the failing test**

Create `backend/tests/extraction/test_brand_discovery.py`:

```python
"""Untracked brand discovery (docs/13 stage 8): the rules on hand-written answers."""

from __future__ import annotations

import pytest

from idraft.extraction.brand_discovery import MAX_BRANDS_PER_ANSWER, brand_key, discover_brands


def _keys(text: str, claimed: list[tuple[int, int]] | None = None) -> list[str]:
    return [fact.brand_key for fact in discover_brands(text, claimed or [])]


@pytest.mark.parametrize(
    ("name", "key"),
    [
        ("HubSpot", "hubspot"),
        ("The HubSpot, Inc.", "hubspot"),
        ("hubspot.com", "hubspot"),
        ("Monday.com", "monday"),
        ("Zoho CRM\u2122", "zoho crm"),
        ("Caf\u00e9 Nero Ltd", "cafe nero"),
        ("Pros", None),
        ("Key Features", None),
        ("2026", None),
        ("  ", None),
        ("x", None),
    ],
)
def test_a_brand_key_ignores_case_accents_punctuation_and_a_legal_suffix(
    name: str, key: str | None
) -> None:
    assert brand_key(name) == key


def test_a_list_item_leads_with_the_brand_as_bold_text_link_text_or_a_title_case_run() -> None:
    text = (
        "1. **HubSpot CRM** - Free tier.\n"
        "2. **Zoho CRM**: Good value.\n"
        "3. [Pipedrive](   ) - Best for pipelines.\n"
        "- Salesforce Essentials: Powerful.\n"
        "- **Pros:** easy to use\n"
    )

    facts = discover_brands(text, [])

    assert [(fact.brand_key, fact.rule) for fact in facts] == [
        ("hubspot crm", "list_lead"),
        ("zoho crm", "list_lead"),
        ("pipedrive", "list_lead"),
        ("salesforce essentials", "list_lead"),
    ]


def test_bold_text_that_joins_the_brand_to_a_description_leads_with_the_brand_only() -> None:
    assert _keys("- **Pipedrive: best for small teams**\n") == ["pipedrive"]
    assert _keys("- **Pipedrive - best for small teams**\n") == ["pipedrive"]


def test_a_proper_noun_inside_a_sentence_is_found_but_the_first_word_of_a_sentence_is_not() -> None:
    text = "However, many teams compare Salesforce with Monday.com. Pick HubSpot for a free start."

    facts = discover_brands(text, [])

    assert [(fact.brand_key, fact.rule) for fact in facts] == [
        ("salesforce", "proper_noun"),
        ("monday", "proper_noun"),
        ("hubspot", "proper_noun"),
    ]


def test_a_short_all_capitals_word_is_a_term_and_not_a_brand() -> None:
    assert _keys("The best CRM and API for SEO work is Pipedrive.") == ["pipedrive"]


def test_a_name_after_a_dash_or_colon_is_a_sentence_start_and_is_skipped() -> None:
    assert _keys("Cost - Free tier. Note: Pricing varies.") == []


def test_a_name_the_list_rule_found_is_counted_once_and_a_repeat_adds_to_its_count() -> None:
    text = "1. **HubSpot** - the leader.\nPick HubSpot when you start.\n"

    (fact,) = discover_brands(text, [])

    assert (fact.brand_key, fact.mention_count, fact.rule) == ("hubspot", 2, "list_lead")
    assert fact.first_char_offset == text.index("HubSpot")


def test_a_span_a_tracked_entity_claimed_is_not_found_again() -> None:
    text = "We suggest Acme SOC and Rival Watch for this."
    claimed = [(text.index("Acme SOC"), text.index("Acme SOC") + len("Acme SOC"))]

    assert _keys(text, claimed) == ["rival watch"]


def test_the_first_offset_is_in_code_points_and_the_facts_follow_the_text_order() -> None:
    text = "Caf\u00e9 owners prefer Zoho first, then Pipedrive."

    first, second = discover_brands(text, [])

    assert (first.brand_key, first.first_char_offset) == ("zoho", text.index("Zoho"))
    assert second.first_char_offset == text.index("Pipedrive")


def test_an_answer_keeps_at_most_the_first_brands_it_names() -> None:
    names = [f"Brand{chr(65 + i)}{chr(65 + j)}" for i in range(7) for j in range(7)]
    text = "\n".join(f"{n}. **{name}** - x" for n, name in enumerate(names, 1))

    assert len(discover_brands(text, [])) == MAX_BRANDS_PER_ANSWER


def test_an_empty_answer_names_no_brand() -> None:
    assert discover_brands("", []) == ()


def _first(text: str) -> tuple[str, str, int]:
    (fact,) = discover_brands(text, [])
    return fact.brand_key, fact.display_name, fact.first_char_offset


def test_the_offset_is_where_the_displayed_name_starts_when_a_lead_is_trimmed() -> None:
    for text in ["1. **'HubSpot'**: nice\n", "1. ** HubSpot **: nice\n", "1. **`Zoho`**: nice\n"]:
        key, name, offset = _first(text)
        assert text[offset : offset + len(name)] == name, (text, name, offset)
        assert key in {"hubspot", "zoho"}


def test_a_claimed_span_beside_a_name_does_not_hide_it() -> None:
    text = "Compare Salesforce & HubSpot today."
    claimed = [(text.index("HubSpot"), text.index("HubSpot") + len("HubSpot"))]
    assert _keys(text, claimed) == ["salesforce"]
    lead = "1. **HubSpot: better than Pipedrive**\n"
    claimed = [(lead.index("Pipedrive"), lead.index("Pipedrive") + len("Pipedrive"))]
    assert _keys(lead, claimed) == ["hubspot"]


def test_numbered_headings_lead_with_the_brand() -> None:
    text = "### 1. HubSpot\n**Best for:** teams\n### 2. Zoho CRM\n"
    assert _keys(text) == ["hubspot", "zoho crm"]
    assert _keys("## Key Features\n## Why Choose HubSpot\n") == []


def test_a_capitalised_word_after_a_bold_label_or_a_table_cell_starts_a_sentence() -> None:
    text = (
        "- **Pros:** Free tier\n"
        "**Best for:** Small teams\n"
        "| Tool | Pipeline |\n"
        "**Tip:** Try Zoho first.\n"
    )
    assert _keys(text) == ["zoho"]


def test_a_bold_lead_that_is_a_feature_and_not_a_brand_is_not_a_brand() -> None:
    text = (
        "1. **Free Trial Available**\n"
        "2. **Customer Support** - great\n"
        "3. **Mobile App**\n"
        "4. **Pros and Cons of Jira**\n"
    )
    assert _keys(text) == []


def test_a_generic_label_before_a_colon_gives_way_to_the_name_after_it() -> None:
    assert _keys("6. **Best Overall: Asana**\n") == ["asana"]


def test_a_run_never_joins_words_across_of_or_an_ampersand() -> None:
    assert _keys("Dr. Smith of Stanford says no.") == ["stanford"]


def test_non_ascii_capitals_and_names_are_kept() -> None:
    assert _keys("Compare \u00d8rsted and \u00c9clair and \u00dcnal Labs.") == [
        "orsted",
        "eclair",
        "unal labs",
    ]
    assert brand_key("Ben & Jerry's") == "ben & jerrys"
    assert brand_key("hubspot.com/pricing") == "hubspot"
    assert brand_key("B\u044f\u043d\u0434\u0435\u043a\u0441") is not None


def test_a_symbol_or_emoji_before_a_name_starts_a_new_sentence() -> None:
    assert _keys("We use Zoho CRM. \U0001f680 Then Pipedrive wins.") == ["zoho crm", "pipedrive"]


def test_list_leads_keep_their_place_when_noise_fills_the_cap() -> None:
    noise = ", ".join(f"Name{chr(65 + i // 26)}{chr(65 + i % 26)}" for i in range(45))
    text = f"We looked at {noise}.\n1. **RealBrand**: x\n"
    assert "realbrand" in _keys(text)


def test_a_one_character_name_is_never_a_brand_even_when_its_key_is_longer() -> None:
    # `Æ` transliterates to the key "ae", but the name shown is one character: the table
    # refuses a display name under two characters, so it must never leave the rules
    assert _keys("1. Æ - small\n2. Zeta Guard - x") == ["zeta guard"]


def test_a_display_name_is_at_most_eighty_characters() -> None:
    # Many interior apostrophes: a long name whose key (apostrophes dropped) is short
    (fact,) = discover_brands("We use " + "A'" * 48 + "z today.", [])
    assert 2 <= len(fact.display_name) <= 80
```

- [ ] **Step 2: Run it to verify it fails**

Run: `cd backend && uv run --frozen pytest tests/extraction/test_brand_discovery.py --no-cov -n 0 -q`
Expected: FAIL with `ModuleNotFoundError: No module named 'idraft.extraction.brand_discovery'`.

- [ ] **Step 3: Write the module**

Create `backend/src/idraft/extraction/brand_discovery.py`:

```python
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

# 1: list lead and proper noun rules.
DISCOVERY_VERSION: Final = 1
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
    reporting automation
    """.split()  # noqa: SIM905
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
    folded = re.sub("[\u2122\u00ae\u00a9'\u2019]", "", folded).translate(_TRANSLIT)
    # `hubspot.com/pricing` is `hubspot`; `monday.com` is a brand though `monday` alone is a weekday
    domain_form = re.search(_DOMAIN, folded) is not None
    if domain_form:
        folded = folded.split("/")[0]
    tokens = [token for token in re.split(r"[^\w&+]+|_+", re.sub(_DOMAIN, "", folded)) if token]
    while tokens and tokens[0] == "the":
        tokens.pop(0)
    while tokens and tokens[-1] in _LEGAL:
        tokens.pop()
    key = " ".join(tokens)
    if not _MIN_KEY <= len(key) <= _MAX_KEY or key.isdigit():
        return None
    if not domain_form and all(token in _STOP for token in tokens):
        return None
    if tokens[0] in _GENERIC_HEAD or tokens[-1] in _GENERIC_TAIL:
        return None
    return key


def _clean(name: str) -> str:
    return _PAREN.sub("", name).strip(" \t:.-\u2013\u2014*_`\"'")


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
    found: list[_Candidate] = []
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


def _is_term(word: str) -> bool:
    """`CRM`, `API`, `SEO`: a short all-capitals word in running text is a term, not a brand."""
    return word.isupper() and len(word) <= 4


def _proper_nouns(text: str) -> list[_Candidate]:
    found: list[_Candidate] = []
    for match in _PROPER.finditer(text):
        run = match.group()
        if _is_term(run):
            continue
        if not _starts_sentence(text, match.start()):
            found.append(_Candidate("proper_noun", run, match.start(), match.end()))
            continue
        # The first word of a sentence or a line is capitalised anyway: it says nothing
        first, _, rest = run.partition(" ")
        if rest and not _is_term(rest):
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
    claimed_spans = _Spans(claimed)
    # A name the list rule found is not counted again by the proper noun rule
    candidates = leads + [
        noun for noun in _proper_nouns(shown) if not lead_spans.touches(noun.start, noun.end)
    ]
    found: dict[str, BrandFact] = {}
    for candidate in sorted(candidates, key=lambda c: (_RANK[c.rule], c.start)):
        name = _clean(candidate.raw)
        key = brand_key(name)
        # The key can be longer than the name shown (`Æ` is "ae"): the table keeps names of
        # at least `_MIN_KEY` characters, so a shorter one is never a brand
        if key is None or len(name) < _MIN_KEY:
            continue
        # The offset is where the name shown starts, after anything `_clean` trimmed
        start = candidate.start + candidate.raw.index(name)
        if claimed_spans.touches(start, start + len(name)):
            continue
        kept = found.get(key)
        if kept is None:
            if len(found) < MAX_BRANDS_PER_ANSWER:
                found[key] = BrandFact(key, name[:_MAX_NAME], 1, start, candidate.rule)
            continue
        found[key] = BrandFact(
            key,
            kept.display_name,
            kept.mention_count + 1,
            min(kept.first_char_offset, start),
            kept.rule,
        )
    return tuple(sorted(found.values(), key=lambda fact: fact.first_char_offset))
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd backend && uv run --frozen pytest tests/extraction/test_brand_discovery.py --no-cov -n 0 -q`
Expected: `33 passed`.

- [ ] **Step 5: Lint and type check**

Run: `cd backend && uv run ruff check src/idraft/extraction/brand_discovery.py tests/extraction/test_brand_discovery.py && uv run ruff format --check src/idraft/extraction/brand_discovery.py tests/extraction/test_brand_discovery.py && uv run mypy`
Expected: all three pass.

- [ ] **Step 6: Commit**

```bash
git add backend/src/idraft/extraction/brand_discovery.py backend/tests/extraction/test_brand_discovery.py
git commit -m "Extraction: find the brand names an answer presents that no tracked entity claims"
```

- [ ] **Step 7: Review.** Dispatch one review subagent with `model: "sonnet"` on the diff of this task. Brief: the two files, docs/13 stage 8 (candidate sources 1 and 3), the rules in the module docstring; ask for inputs that crash, that find a tracked name twice, or that find obvious non-brands in realistic ChatGPT, Gemini and AI Mode answers, each proven by running `discover_brands`. Fix what it proves, rerun Step 4 and 5, amend the commit.

---

### Task 2: Brands come out of `extract_answer_facts`

**Files:**
- Modify: `backend/src/idraft/extraction/ai_facts.py` (imports; `EXTRACTOR_VERSION` comment at line 56; `AnswerFacts` at line 131; `extract_answer_facts` at lines 139 to 172)
- Modify: `backend/tests/extraction/test_ai_facts.py` (append)
- Modify: `backend/tests/collectors/test_ai_rederive.py:117` and `backend/tests/collectors/test_ai_prompt_ingest.py:161` (version 2 becomes 3)

- [ ] **Step 1: Write the failing tests**

Append to `backend/tests/extraction/test_ai_facts.py`:

```python
def test_brands_are_the_names_no_tracked_entity_claimed() -> None:
    text = (
        "Top picks:\n\n"
        "1. **Acme SOC** - fast.\n"
        "2. **Zeta Guard** - cheap.\n"
        "3. **Rival Watch** - old.\n"
    )

    facts = _facts(text)

    # Acme SOC and Rival Watch are tracked: their spans are claimed. Zeta Guard is nobody's.
    assert [(b.brand_key, b.rule) for b in facts.brands] == [("zeta guard", "list_lead")]
    assert facts.brands[0].first_char_offset == text.index("Zeta Guard")


def test_an_answer_without_text_has_no_brands() -> None:
    assert _facts(None).brands == ()
```

- [ ] **Step 2: Run them to verify they fail**

Run: `cd backend && uv run --frozen pytest tests/extraction/test_ai_facts.py -k "brands" --no-cov -n 0 -q`
Expected: FAIL with `AttributeError: 'AnswerFacts' object has no attribute 'brands'`.

- [ ] **Step 3: Implement**

In `backend/src/idraft/extraction/ai_facts.py`:

1. Add after the `from idraft.extraction.aliases import ...` line:

```python
from idraft.extraction.brand_discovery import BrandFact, discover_brands
```

2. Replace the version comment and constant:

```python
# 2: stages 9 and 10 (recommendation and sentiment).
EXTRACTOR_VERSION: Final = 2
```

with

```python
# 2: stages 9 and 10 (recommendation and sentiment).
# 3: stage 8 (the brand names no tracked entity claims).
EXTRACTOR_VERSION: Final = 3
```

3. Replace the `AnswerFacts` class:

```python
@dataclass(frozen=True, slots=True)
class AnswerFacts:
    citations: tuple[CitationFact, ...]
    mentions: tuple[MentionFact, ...]
    fact: ObservationFact
    brands: tuple[BrandFact, ...]
```

4. In `extract_answer_facts`, after the line `shown = blank_link_targets(text) if text else ""` add:

```python
    # Every span a tracked entity matched is spoken for, a watched or uncertain one included
    claimed = [span for mention in mentions for span in mention.evidence_spans]
    brands = discover_brands(shown, claimed) if text else ()
```

and replace the last line of the function with:

```python
    return AnswerFacts(citations=citations, mentions=mentions, fact=fact, brands=brands)
```

5. In `backend/tests/collectors/test_ai_rederive.py` line 117 change `== (2, 1)` to `== (3, 1)`; in `backend/tests/collectors/test_ai_prompt_ingest.py` line 161 change `== (2, 1)` to `== (3, 1)`.

- [ ] **Step 4: Run the tests**

Run: `cd backend && uv run --frozen pytest tests/extraction -n 0 --no-cov -q`
Expected: all extraction tests pass. Database tests wait for Task 3 and 4.

- [ ] **Step 5: Lint, type check, commit**

Run: `cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy`
Expected: pass.

```bash
git add backend/src/idraft/extraction/ai_facts.py backend/tests/extraction/test_ai_facts.py backend/tests/collectors/test_ai_rederive.py backend/tests/collectors/test_ai_prompt_ingest.py
git commit -m "Extraction: AnswerFacts carries the brands no tracked entity claims, extractor version 3"
```

- [ ] **Step 6: Review** as in Task 1 (Sonnet), on this task's diff. Ask specifically whether `claimed` can miss a tracked span (watch entities, products counted as their brand, `uncertain` mentions) and whether bumping the version leaves any reader of `derivations` wrong.

---

### Task 3: The table

**Files:**
- Create: `backend/src/idraft/db/migrations/versions/0053_observation_brands.py`
- Modify: `backend/src/idraft/db/tables.py` (insert after the `ai_entity_mentions` table, before `ai_observation_facts`)
- Modify: `backend/tests/db/test_tables.py:93`, `backend/tests/db/test_grants.py:505`, `backend/tests/db/support.py:68`, `backend/tests/security/test_cross_tenant.py:1801`, `backend/tests/db/test_maintenance.py:37`, `backend/tests/db/test_ai_schema.py:22`

Check the newest migration first: `ls backend/src/idraft/db/migrations/versions | tail -2`. This plan assumes `0052`; if a later one exists on `origin/develop`, name this one the next number and set `down_revision` to it.

- [ ] **Step 1: Write the failing schema test**

Append to `backend/tests/db/test_ai_schema.py`:

```python
async def test_observation_brands_is_a_range_partitioned_and_registered_table(
    migrated: PostgresServer,
) -> None:
    async with connection(migrated) as db:
        strategy = await db.fetchval(
            "SELECT partstrat FROM pg_partitioned_table "
            "WHERE partrelid = 'ai.observation_brands'::regclass"
        )
        registered = await db.fetchval(
            "SELECT count(*) FROM ops.partitioned_tables "
            "WHERE parent = 'ai.observation_brands'::regclass"
        )
    assert (strategy, registered) == ("r", 1)
```

- [ ] **Step 2: Run it to verify it fails**

Run: `cd backend && uv run --frozen pytest tests/db/test_ai_schema.py -k observation_brands --no-cov -n 0 -q`
Expected: FAIL (`relation "ai.observation_brands" does not exist`).

- [ ] **Step 3: Write the migration**

Create `backend/src/idraft/db/migrations/versions/0053_observation_brands.py`:

```python
"""Brand names no tracked entity claims, per answer (market share of voice, plan 1).

`ai.observation_brands` holds, for each answer and derivation, the brand names the answer presents
that no tracked entity matched (docs/13 stage 8, V1 text rules). It is partitioned and written like
`ai.entity_mentions`: the worker inserts, nothing is updated or deleted by the runtime roles, and a
newer derivation leaves the old rows as history with `is_current` false.

Revision ID: 0053
Revises: 0052
"""

from __future__ import annotations

from alembic import op

from idraft.db.ddl import grants, statements, tenant_isolation

revision: str = "0053"
down_revision: str | None = "0052"
branch_labels: str | tuple[str, ...] | None = None
depends_on: str | tuple[str, ...] | None = None

_TABLES = """
CREATE TABLE ai.observation_brands (
    observation_id    bigint NOT NULL,
    observed_at       timestamptz NOT NULL,
    brand_key         text NOT NULL CHECK (length(brand_key) BETWEEN 2 AND 60),
    derivation_id     integer NOT NULL,
    workspace_id      uuid NOT NULL,
    project_id        uuid NOT NULL,
    engine_code       text NOT NULL,
    display_name      text NOT NULL CHECK (length(display_name) BETWEEN 2 AND 80),
    mention_count     smallint NOT NULL CHECK (mention_count >= 1),
    first_char_offset integer NOT NULL CHECK (first_char_offset >= 0),
    rule              text NOT NULL CHECK (rule IN ('list_lead','proper_noun')),
    is_current        boolean NOT NULL DEFAULT true,
    PRIMARY KEY (observation_id, observed_at, brand_key, derivation_id),
    FOREIGN KEY (observation_id, observed_at, workspace_id)
        REFERENCES ai.observations (id, observed_at, workspace_id) ON DELETE CASCADE,
    FOREIGN KEY (derivation_id, workspace_id) REFERENCES ai.derivations (id, workspace_id)
) PARTITION BY RANGE (observed_at);

CREATE INDEX observation_brands_project_brand_observed
    ON ai.observation_brands (project_id, brand_key, observed_at) WHERE is_current;

INSERT INTO ops.partitioned_tables (parent) VALUES ('ai.observation_brands');

SELECT ops.maintain_partitions();
"""


def upgrade() -> None:
    for statement in statements(_TABLES):
        op.execute(statement)
    for statement in tenant_isolation("ai.observation_brands"):
        op.execute(statement)
    for statement in grants("ai.observation_brands", api="SELECT", worker="SELECT, INSERT"):
        op.execute(statement)


def downgrade() -> None:
    # Local development only: what the table holds is lost.
    op.execute(
        "DELETE FROM ops.partitioned_tables WHERE parent = 'ai.observation_brands'::regclass"
    )
    op.execute("DROP TABLE ai.observation_brands")
```

- [ ] **Step 4: Declare the Core table**

In `backend/src/idraft/db/tables.py`, insert after the `ai_entity_mentions` definition (which ends with `schema="ai",\n)`) and before `ai_observation_facts = Table(`:

```python
ai_observation_brands = Table(
    "observation_brands",
    metadata,
    Column("observation_id", BigInteger, primary_key=True),
    Column("observed_at", DateTime(timezone=True), primary_key=True),
    Column("brand_key", Text, primary_key=True),
    Column("derivation_id", Integer, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("engine_code", Text, nullable=False),
    Column("display_name", Text, nullable=False),
    Column("mention_count", SmallInteger, nullable=False),
    Column("first_char_offset", Integer, nullable=False),
    Column("rule", Text, nullable=False),
    Column("is_current", Boolean, nullable=False, server_default=FetchedValue()),
    _answer_key(),
    ForeignKeyConstraint(
        ["derivation_id", "workspace_id"], [ai_derivations.c.id, ai_derivations.c.workspace_id]
    ),
    schema="ai",
)
```

- [ ] **Step 5: Name the table in the six lists**

- `backend/tests/db/test_tables.py` after `"ai.entity_mentions",` add `"ai.observation_brands",`.
- `backend/tests/db/test_grants.py` after the `"ai.entity_mentions": (READ, access("SELECT, INSERT")),` line add `"ai.observation_brands": (READ, access("SELECT, INSERT")),`.
- `backend/tests/db/support.py` after `"ai.entity_mentions": "workspace_id",` add `"ai.observation_brands": "workspace_id",`.
- `backend/tests/security/test_cross_tenant.py` after `"ai.entity_mentions": "workspace_id",` add `"ai.observation_brands": "workspace_id",`.
- `backend/tests/db/test_maintenance.py:37` and `backend/tests/db/test_ai_schema.py:22`: the `PARTITIONED` tuples become `("ai.observations", "ai.citations", "ai.entity_mentions", "ai.observation_facts", "ai.observation_brands")`.

- [ ] **Step 6: Run the database tests**

Run (Docker env above): `cd backend && uv run --frozen pytest tests/db/test_ai_schema.py tests/db/test_tables.py tests/db/test_grants.py tests/db/test_maintenance.py tests/security/test_cross_tenant.py --no-cov -n 0 -q`
Expected: all pass. If `test_tables.py` or `test_grants.py` reports another list or another table I did not name, add the new table to that list the same way as its neighbour `ai.entity_mentions`; do not weaken an assertion.

- [ ] **Step 7: Lint, type check, commit**

Run: `cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy && uv run lint-imports`
Expected: pass.

```bash
git add backend/src/idraft/db backend/tests/db backend/tests/security
git commit -m "Database: ai.observation_brands, the brand names no tracked entity claims, per answer"
```

- [ ] **Step 8: Review** (Sonnet) on this task's diff: partition registration, row-level security, grants least privilege, the foreign keys against `ai.observations` and `ai.derivations`, downgrade.

---

### Task 4: Write the brands on ingest and replace them on rederive

**Files:**
- Modify: `backend/src/idraft/collectors/ai_answer_rows.py` (import; new function after `insert_mentions`)
- Modify: `backend/src/idraft/collectors/ai_prompt_ingest.py` (import, call after line 201)
- Modify: `backend/src/idraft/collectors/ai_overview_ingest.py` (import, call after line 181)
- Modify: `backend/src/idraft/collectors/ai_rederive.py`
- Modify: `backend/src/idraft/cli.py` (the `_rederive_facts` output and the module docstring line 27)
- Create: `backend/tests/collectors/test_ai_brands.py`

- [ ] **Step 1: Write the failing integration tests**

Create `backend/tests/collectors/test_ai_brands.py`:

```python
"""Brands no tracked entity claims: written when an answer is ingested, replaced when its facts
are derived again, and only reported on a dry run."""

from __future__ import annotations

from typing import Any

import pytest

from idraft import cli
from idraft.collectors.ai_prompt_ingest import ingest
from idraft.config.settings import to_sqlalchemy_url
from tests.api.auth.support import execute, fetch
from tests.collectors.ai_support import (
    AiWorld,
    add_prompt,
    chatgpt_answer,
    fetched_ai_task,
    make_ai_world,
)
from tests.collectors.rank_support import Ledger
from tests.collectors.test_fetching import MemoryStore
from tests.conftest import PostgresServer

# Eventus Security is the own brand of the world; the other two names are nobody's.
TEXT = (
    "Top managed SOC providers:\n\n"
    "1. **Eventus Security** - 24/7 monitoring.\n"
    "2. **Zeta Guard** - fast onboarding.\n"
    "3. **Orbit Shield** - low cost.\n"
)


@pytest.fixture
async def world(migrated: PostgresServer, worker_db: Ledger) -> AiWorld:
    return await make_ai_world(migrated)


async def _ingested(worker_db: Ledger, pg: PostgresServer, world: AiWorld) -> int:
    store = MemoryStore()
    prompt = await add_prompt(pg, world.project, "Which managed SOC providers are best?")
    await fetched_ai_task(worker_db, pg, world.project, prompt, chatgpt_answer(TEXT, []), store)
    await ingest(worker_db, store)
    rows = await fetch(pg, "SELECT id FROM ai.observations WHERE project_id = $1", world.project.id)
    assert len(rows) == 1
    observation_id: int = rows[0]["id"]
    return observation_id


async def _brands(pg: PostgresServer, observation_id: int) -> list[dict[str, Any]]:
    rows = await fetch(
        pg,
        "SELECT brand_key, display_name, mention_count, rule, is_current, derivation_id "
        "FROM ai.observation_brands WHERE observation_id = $1 "
        "ORDER BY derivation_id, first_char_offset",
        observation_id,
    )
    return [dict(row) for row in rows]


async def _stale(pg: PostgresServer, world: AiWorld) -> None:
    await execute(
        pg,
        "UPDATE ai.derivations SET extractor_version = 2 WHERE project_id = $1",
        world.project.id,
    )


async def test_ingest_writes_the_names_no_tracked_entity_claims(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    observation_id = await _ingested(worker_db, migrated, world)

    brands = await _brands(migrated, observation_id)

    # The own brand is tracked, so it is not a brand here; the two others are, in text order.
    assert [(b["brand_key"], b["display_name"], b["rule"]) for b in brands] == [
        ("zeta guard", "Zeta Guard", "list_lead"),
        ("orbit shield", "Orbit Shield", "list_lead"),
    ]
    assert all(b["is_current"] and b["mention_count"] == 1 for b in brands)


async def test_a_dry_run_reports_the_brands_and_writes_nothing(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    observation_id = await _ingested(worker_db, migrated, world)
    await _stale(migrated, world)
    before = await _brands(migrated, observation_id)

    report = await cli.rederive_facts(
        to_sqlalchemy_url(migrated.url("migrator")), world.project.id, dry_run=True
    )

    assert report is not None
    assert report.brands == 2
    assert dict(report.top_brands) == {"Zeta Guard": 1, "Orbit Shield": 1}
    assert await _brands(migrated, observation_id) == before


async def test_a_run_replaces_the_brands_and_keeps_the_old_rows_as_history(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    observation_id = await _ingested(worker_db, migrated, world)
    await _stale(migrated, world)

    report = await cli.rederive_facts(
        to_sqlalchemy_url(migrated.url("migrator")), world.project.id, dry_run=False
    )

    assert report is not None
    brands = await _brands(migrated, observation_id)
    old = [b for b in brands if not b["is_current"]]
    new = [b for b in brands if b["is_current"]]
    assert [b["brand_key"] for b in old] == [b["brand_key"] for b in new]
    assert {b["derivation_id"] for b in old}.isdisjoint({b["derivation_id"] for b in new})
    assert len(new) == 2

    again = await cli.rederive_facts(
        to_sqlalchemy_url(migrated.url("migrator")), world.project.id, dry_run=False
    )
    assert again is not None and again.candidates == 0
    assert await _brands(migrated, observation_id) == brands
```

- [ ] **Step 2: Run them to verify they fail**

Run (Docker env above): `cd backend && uv run --frozen pytest tests/collectors/test_ai_brands.py --no-cov -n 0 -q`
Expected: FAIL (no rows written; `RederiveReport` has no `brands`). If the stored `answer_text` differs from `TEXT` (print it in the first test), adapt `TEXT`, never the rules.

- [ ] **Step 3: `insert_brands`**

In `backend/src/idraft/collectors/ai_answer_rows.py` add `ai_observation_brands` to the `from idraft.db.tables import (...)` list, and add after `insert_mentions`:

```python
async def insert_brands(
    db: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    engine_code: str,
    observation_id: int,
    observed_at: datetime,
    derivation_id: int,
    facts: AnswerFacts,
) -> None:
    """The brand names no tracked entity claims in one answer under one derivation (also used to
    derive them again)."""
    if not facts.brands:
        return
    await db.execute(
        insert(ai_observation_brands),
        [
            {
                "observation_id": observation_id,
                "observed_at": observed_at,
                "brand_key": brand.brand_key,
                "derivation_id": derivation_id,
                "workspace_id": workspace_id,
                "project_id": project_id,
                "engine_code": engine_code,
                "display_name": brand.display_name[:80],
                "mention_count": min(brand.mention_count, SMALLINT_MAX),
                "first_char_offset": brand.first_char_offset,
                "rule": brand.rule,
                "is_current": True,
            }
            for brand in facts.brands
        ],
    )
```

- [ ] **Step 4: The two ingest call sites**

In `ai_prompt_ingest.py` add `insert_brands,` to the `from idraft.collectors.ai_answer_rows import (...)` list (alphabetical: after `insert_citations,`), and insert directly after the `await insert_mentions(...)` call (ends at the line `facts=facts,\n    )` before `await insert_fact(`):

```python
    await insert_brands(
        db,
        workspace_id=task.workspace_id,
        project_id=task.project_id,
        engine_code=subject.engine_code,
        observation_id=observation_id,
        observed_at=observed_at,
        derivation_id=derivation_id,
        facts=facts,
    )
```

In `ai_overview_ingest.py` do the same with its own names:

```python
    await insert_brands(
        db,
        workspace_id=workspace_id,
        project_id=project_id,
        engine_code=ENGINE,
        observation_id=observation_id,
        observed_at=observed_at,
        derivation_id=derivation_id,
        facts=facts,
    )
```

- [ ] **Step 5: Rederive**

In `backend/src/idraft/collectors/ai_rederive.py`:

1. Imports: `from idraft.collectors.ai_answer_rows import current_derivation, insert_brands, insert_mentions` and add `ai_observation_brands,` to the `from idraft.db.tables import (...)` list.
2. In `RederiveReport` add:

```python
    # Brand names no tracked entity claims: rows a run makes (counted on a dry run too) and how
    # many answers name each, so a dry run shows how noisy the rules are on real answers.
    brands: int = 0
    top_brands: Counter[str] = field(default_factory=Counter)
```

3. In `_again`, after `report.mention_changes += ...` add:

```python
    report.brands += len(facts.brands)
    report.top_brands.update(brand.display_name for brand in facts.brands)
```

4. In `_again`, change `f, m = ai_observation_facts.c, ai_entity_mentions.c` to `f, m, b = ai_observation_facts.c, ai_entity_mentions.c, ai_observation_brands.c`; add, after the `delete(ai_entity_mentions)` statement:

```python
    await db.execute(
        delete(ai_observation_brands).where(
            b.observation_id == key["observation_id"],
            b.observed_at == key["observed_at"],
            b.derivation_id == derivation_id,
        )
    )
```

after the `update(ai_entity_mentions)` statement:

```python
    await db.execute(
        update(ai_observation_brands)
        .where(b.observation_id == key["observation_id"], b.observed_at == key["observed_at"])
        .values(is_current=False)
    )
```

and after the `await insert_mentions(...)` call:

```python
    await insert_brands(
        db,
        workspace_id=row["workspace_id"],
        project_id=row["project_id"],
        engine_code=row["engine_code"],
        observation_id=row["observation_id"],
        observed_at=row["observed_at"],
        derivation_id=derivation_id,
        facts=facts,
    )
```

5. Update the module docstring's last paragraph sentence list: after "(mentions, order, prominence, recommendation, sentiment)" add ", and the brand names no tracked entity claims".

- [ ] **Step 6: The command prints them**

In `backend/src/idraft/cli.py`, in `_rederive_facts`, build `top` before `lines` and add two lines:

```python
    top = ", ".join(f"{name} {count}" for name, count in report.top_brands.most_common(15))
```

and in `lines`, after the `f"valid answers by tone of the own brand: ..."` entry:

```python
        f"brand names no tracked brand claims: {report.brands}",
        f"most named: {top or 'none'}",
```

Update the docstring at line 27 (`rederive-facts --project UUID ...`) by appending ", and the brand names no tracked brand claims" to its list of what is derived. Read the lines around it first to keep its wording.

- [ ] **Step 7: Run the tests**

Run: `cd backend && uv run --frozen pytest tests/collectors/test_ai_brands.py tests/collectors/test_ai_rederive.py tests/collectors/test_ai_prompt_ingest.py tests/collectors/test_ai_end_to_end.py --no-cov -n 0 -q`
Expected: all pass. If a test asserts the full text the command prints, add the two new lines to its expectation.

- [ ] **Step 8: Lint, type check, import contracts, commit**

Run: `cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy && uv run lint-imports`
Expected: pass.

```bash
git add backend/src backend/tests
git commit -m "Collectors: write the brand names no tracked entity claims on ingest, replace them on rederive"
```

- [ ] **Step 9: Review** (Sonnet) on this task's diff: the three call sites write the same rows, a rederive of a half finished earlier run is idempotent, `is_current` flips for brands as for mentions, no write without the workspace, no brand row for an answer with `text` None.

---

### Task 5: Docs and the measurement on real answers

**Files:**
- Modify: `docs/13-ai-extraction-engine.md` (after the stage 8 paragraph that ends "...creates the entity with the display name as alias and linked domains).")

- [ ] **Step 1: Say what V1 stores**

In `docs/13-ai-extraction-engine.md`, directly after the sentence `The Competitor Intelligence screen lists candidates by `prompt_count` with one-click "track as competitor" (creates the entity with the display name as alias and linked domains).` add a blank line and:

```markdown
**Built in V1 (2026-12):** the per-project aggregate above is not built. What is built is its source: `ai.observation_brands`, one row per answer, derivation and brand name (`brand_key`, `display_name`, `mention_count`, `first_char_offset`, `rule`), written by `idraft.extraction.brand_discovery` next to the entity mentions and derived again by `rederive-facts`. Only candidate sources 1 and 3 run (list leads and proper nouns); source 2 needs the citations, which a rederive does not read. A product and its brand are two names. A reader decides how much support a name needs (answers and prompts naming it) before it counts as a brand; the Overview market share of voice is the first reader. `ai.entity_candidates`, with the accepted and ignored states, stays for the "track as competitor" action.
```

- [ ] **Step 2: Commit**

```bash
git add docs/13-ai-extraction-engine.md
git commit -m "Docs: what stage 8 stores in V1"
```

- [ ] **Step 3: Whole-branch review** (Sonnet): the four commits together against this plan and the decisions at its top. Fix what it proves.

- [ ] **Step 4: Report to the owner, do not release.** The owner decides the release (`infra/ship.sh`, "ship it"). After a release the measurement is two commands the owner (or a session told to) runs on the server through the normal operations path, never by hand on `/etc/idraft`:

```bash
rederive-facts --project <Eventus project UUID> --dry-run
```

The dry run prints `brand names no tracked brand claims` and the 15 `most named`. That list is the evidence plan 2 needs: how many real competitors the rules find, and how much noise (people, places, product variants) is in it. Plan 2 starts from that output, not before. A real run (`rederive-facts` without `--dry-run`) then fills the history.

---

## Self-review

**Spec coverage:** discovery of untracked brands (Task 1, 2); stored per answer so period, platform, group and country scopes work later (Task 3); history from stored answer text with no provider call (Task 4, rederive); both answer paths, prompt answers and rank-check AI Overview (Task 4, two call sites); measurement before any API or UI (Task 5). The owner's decisions are in the header and consumed by plans 2 and 3.

**Placeholders:** none; the one conditional is the migration number, which has a rule.

**Types:** `BrandFact` fields (`brand_key`, `display_name`, `mention_count`, `first_char_offset`, `rule`) are the column names of `ai.observation_brands`; `AnswerFacts.brands` is read by `insert_brands` and `_again`; `RederiveReport.brands` and `top_brands` are read by the CLI and the tests.

**Known limits, stated:** product variants are two names; list rules miss names in prose lists; `proper_noun` finds people and places, so no reader may count a name from that rule alone without support; answers ingested before the release have no brands until `rederive-facts` runs.

## Plans that follow (outline only, written after the measurement)

**Plan 2: market share of voice API (backend).** A summary read that, for a scope (period, platform, group, country), counts per brand the valid answers naming it: tracked entities from `ai.entity_mentions` (accepted, in the share of voice set) and the rest from `ai.observation_brands` (`is_current`, valid answers only). Support rule to decide from the measurement: a discovered name counts when at least N answers over at least M prompts name it, or any `list_lead`. Variant merge on read (`hubspot crm` into `hubspot` when `hubspot` exists with support). Output: top 10 by share of mentions, tracked flag and role on each row, the own brand's rank and share even outside the top 10, the denominator (total brand mentions), and the number of brands behind it. Contract doc beside `docs/ai-visibility/contracts/c2-summary.md`, `backend/openapi/v1.json` regenerated, then the web session runs `pnpm gen:api`.

**Plan 3: the Overview card (web, and the design preview).** `ai.share_of_voice` reads plan 2: ten rows, own brand marked "(you)", tracked competitors marked, own row below the list with its rank when outside the top 10, no Other row, "x of y brand mentions" kept (D17), Table view and CSV carry the rank and the flag. The headline tile stays tracked-only. The design preview gets the same card first (standing rule). Later, not in this feature: a "Track as competitor" action on a discovered row.
