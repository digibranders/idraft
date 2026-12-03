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
        ("Café Nero Ltd", "cafe nero"),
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
    text = "Café owners prefer Zoho first, then Pipedrive."

    first, second = discover_brands(text, [])

    assert (first.brand_key, first.first_char_offset) == ("zoho", text.index("Zoho"))
    assert second.first_char_offset == text.index("Pipedrive")


def test_an_answer_keeps_at_most_the_first_brands_it_names() -> None:
    names = [f"Brand{chr(65 + i)}{chr(65 + j)}" for i in range(7) for j in range(7)]
    text = "\n".join(f"{n}. **{name}** - x" for n, name in enumerate(names, 1))

    assert len(discover_brands(text, [])) == MAX_BRANDS_PER_ANSWER


def test_an_empty_answer_names_no_brand() -> None:
    assert discover_brands("", []) == ()
