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


def test_a_brand_keeps_the_span_of_every_place_it_is_named() -> None:
    text = "1. **HubSpot** - the leader.\nPick HubSpot when you start.\n"

    (fact,) = discover_brands(text, [])

    assert [text[start:end] for start, end in fact.spans] == ["HubSpot", "HubSpot"]
    assert fact.is_recommended is False


@pytest.mark.parametrize(
    "name",
    [
        # Places and nationalities the answers name, found on a real project (Eventus, 2026-12-04)
        "India",
        "Indian",
        "Bengaluru",
        "Mumbai",
        "New Delhi",
        "United States",
        # Terms of the field and labels of a list, not vendors
        "Highlight",
        "Response",
        "Managed Detection",
        "Managed Detection and Response",
        "MSSPs",
        "MSSP",
        "Security Operations Center",
        "SOC-as-a-Service",
        "Managed SOC",
        # A national agency, not a vendor
        "CERT-In",
    ],
)
def test_a_place_a_term_of_the_field_or_an_agency_is_not_a_brand(name: str) -> None:
    assert brand_key(name) is None


def test_a_vendor_whose_name_holds_one_of_those_words_is_still_a_brand() -> None:
    assert brand_key("Tata Communications") == "tata communications"
    assert brand_key("Palo Alto Networks") == "palo alto networks"
    assert brand_key("Indian Cyber Security Solutions") == "indian cyber security solutions"
    assert brand_key("Response Force Security") == "response force security"


def test_a_list_lead_of_a_term_is_skipped_and_the_vendors_beside_it_stay() -> None:
    text = (
        "1. **Managed Detection and Response**: watches endpoints.\n"
        "2. **CrowdStrike**: a platform.\n"
        "3. **Wipro**: an Indian firm in Bengaluru.\n"
    )
    assert _keys(text) == ["crowdstrike", "wipro"]


@pytest.mark.parametrize(
    "text",
    [
        # Markdown escapes the model leaves inside bold text and link text
        "1. **CrowdStrike\\**: a platform.\n",
        "1. **CrowdStrike\\: endpoint leader**\n",
        "1. [CrowdStrike\\](https://example.com/falcon) - a platform.\n",
    ],
)
def test_a_backslash_escape_never_stays_in_a_display_name(text: str) -> None:
    (fact,) = discover_brands(text, [])

    assert (fact.brand_key, fact.display_name) == ("crowdstrike", "CrowdStrike")
    assert text[fact.spans[0][0] : fact.spans[0][1]] == "CrowdStrike"


def test_a_brand_written_with_and_without_a_backslash_keeps_one_clean_name() -> None:
    text = "1. **Wipro\\**: managed SOC.\nIn the market, Wipro is also a big name.\n"

    (fact,) = discover_brands(text, [])

    assert (fact.display_name, fact.mention_count) == ("Wipro", 2)


def test_a_single_word_that_the_answer_also_writes_in_lower_case_is_not_a_brand() -> None:
    # `Cyber` and `Incident` are words of the field: the same answer says "cyber" and "incident"
    text = (
        "Firms that sell Cyber services also handle every incident for you. "
        "A Cyber team works on incident response, and cyber risk grows. "
        "Teams that suffer an Incident call CrowdStrike."
    )

    assert _keys(text) == ["crowdstrike"]


def test_a_single_word_brand_the_answer_never_writes_in_lower_case_is_still_found() -> None:
    assert _keys("Teams that need endpoint cover pick Wipro or Notion for notes.") == [
        "wipro",
        "notion",
    ]


def test_a_single_word_rule_does_not_touch_a_name_of_several_words() -> None:
    text = "Teams like Cyber Defence Group because every cyber budget is tight.\n"

    assert _keys(text) == ["cyber defence group"]


def test_the_criteria_labels_found_on_a_real_project_are_not_brands() -> None:
    # Single words: a list lead is exempt from the lower case rule, so these are listed
    text = (
        "- **Compliance\\:** needs a clear compliance story.\n"
        "- **Recovery\\:** and recovery times.\n"
        "- **Technology\\:** technology stack.\n"
        "- **Splunk\\:** a SIEM.\n"
    )

    assert _keys(text) == ["splunk"]


def test_a_brand_that_is_a_common_word_stays_as_a_list_lead_but_not_in_running_text() -> None:
    # Expel, Notion and Slack are vendors and words: written as a list item the answer presents
    # them as one, so the lower case rule leaves them; in a sentence it cannot tell
    listed = (
        "1. **Notion**: a workspace, not just a notion.\n- [Slack](   ) - slack in the budget.\n"
    )
    running = "Teams that need a workspace use Notion, and one notion fits all."

    assert _keys(listed) == ["notion", "slack"]
    assert _keys(running) == []


def test_a_name_inside_a_domain_an_address_or_a_compound_is_not_the_name_in_lower_case() -> None:
    # "wipro.com", an address, "crowdstrike.com/services" and "wipro-style" are not
    # the answer writing the word wipro, sophos or crowdstrike
    text = (
        "Buyers shortlist Wipro, Sophos and CrowdStrike. A wipro-style bench helps.\n"
        "Sources: wipro.com, info\uff20sophos.com, https://crowdstrike.com/services, @wipro, "
        "www.wipro.com/cyber.\n"
    )

    assert _keys(text) == ["wipro", "sophos", "crowdstrike"]


def test_a_list_lead_keeps_its_name_beside_its_own_source_domain() -> None:
    text = "- **Wipro\\:** managed SOC.\n\nSource: wipro.com\n"

    assert _keys(text) == ["wipro"]


def test_a_phrase_name_with_a_linking_word_is_still_a_name() -> None:
    names = ["Carbon Black by VMware", "Made in India Cyber", "Banco di Roma", "Casa del Sol"]
    text = "".join(f"- **{name}**: a vendor.\n" for name in names)

    assert len(_keys(text)) == len(names)


@pytest.mark.parametrize(
    "text",
    [
        "- **CrowdStrike\\:** Strong choice for continuous monitoring\n",
        "decision\\:\n\n- **CrowdStrike\\:** First provider I would invite\n",
    ],
)
def test_the_escaped_colon_of_a_bold_lead_leaves_a_clean_name(text: str) -> None:
    (fact,) = discover_brands(text, [])

    assert (fact.brand_key, fact.display_name, fact.rule) == (
        "crowdstrike",
        "CrowdStrike",
        "list_lead",
    )


def test_an_escaped_number_in_front_of_a_bold_lead_is_not_part_of_the_name() -> None:
    (fact,) = discover_brands("- **3\\. Deloitte Cyber** - consulting\n", [])

    assert (fact.brand_key, fact.display_name) == ("deloitte cyber", "Deloitte Cyber")


def test_a_bold_phrase_with_a_lower_case_word_is_a_criterion_not_a_name() -> None:
    text = (
        "- **Incident response\\:** retainer.\n"
        "- **24\u00d77 emergency response\\:** hotline.\n"
        "- **CERT-In compliance\\:** audit.\n"
        "- **Palo Alto Networks\\:** a vendor.\n"
        "- **Bank of America\\:** a bank.\n"
        "- **Booz Allen Hamilton\\:** a firm.\n"
    )

    assert _keys(text) == ["palo alto networks", "bank of america", "booz allen hamilton"]


def test_a_dotted_name_keeps_its_own_key_and_does_not_absorb_the_bare_word() -> None:
    text = "* **Managed.sa:** Focuses on fintechs.\nWe offer managed services. Managed is a word.\n"

    (fact,) = discover_brands(text, [])

    assert (fact.brand_key, fact.display_name) == ("managed.sa", "Managed.sa")


@pytest.mark.parametrize(
    ("name", "key"),
    [("Managed.sa", "managed.sa"), ("Salesforce, Inc.", "salesforce"), ("Tata Comm.", "tata comm")],
)
def test_a_dot_inside_a_name_stays_and_a_dot_at_its_end_goes(name: str, key: str) -> None:
    assert brand_key(name) == key


def test_the_alt_text_of_an_image_is_not_searched_for_names() -> None:
    text = "![Trustwave - Australian Cyber Conference 2024](   ) We use Zoho CRM."

    assert _keys(text) == ["zoho crm"]


def test_the_bare_group_name_tata_is_not_a_brand_but_its_companies_are() -> None:
    text = "Buyers compare Tata, Tata Communications and Tata Consultancy Services."

    assert _keys(text) == ["tata communications", "tata consultancy services"]


@pytest.mark.parametrize(
    "name",
    [
        *["NBFCs", "NBFC's", "SLAs", "SOCs", "SOCaaS", "MDRaaS", "PCI-DSS", "PCI DSS", "HIPAA"],
        *["DPDP Act", "IRDAI", "GDPR", "AI-driven", "AI-Driven", "AI-powered", "Cloud-based"],
        *["Cyber Defense Centers", "Cyber Defence Centre", "Financial Services", "BFSI"],
    ],
)
def test_a_standard_a_regulator_a_plural_acronym_or_a_service_label_is_not_a_brand(
    name: str,
) -> None:
    text = f"1. **{name}**: a topic.\n"

    assert _keys(text) == []


def test_real_vendors_that_look_like_acronyms_or_standards_stay() -> None:
    names = ["HCLTech", "SISA", "SecureWorks", "ESET", "NTT Data", "IBM Security", "Zscaler"]
    text = "".join(f"- **{name}**: a vendor.\n" for name in names)

    assert _keys(text) == [
        "hcltech",
        "sisa",
        "secureworks",
        "eset",
        "ntt data",
        "ibm security",
        "zscaler",
    ]


def test_a_phrase_the_answer_also_writes_in_lower_case_is_not_a_brand_but_a_vendor_is() -> None:
    # Incident Response and Digital Forensics are services: the answer says them in lower case.
    # Check Point is a vendor: "check" and "point" are words, "check point" is not said.
    text = (
        "- **Incident Response**: the first call.\n"
        "- **Digital Forensics**: after a breach.\n"
        "- **Check Point**: a vendor.\n"
        "Good incident response and digital forensics matter; check every point.\n"
    )

    assert _keys(text) == ["check point"]


def test_a_name_followed_by_a_small_number_is_a_numbered_label_not_a_brand() -> None:
    # `Unit 42` is cut at the digit by the word rule: a name with a number after it is dropped,
    # a year is not a number of the name
    assert _keys("We read about Unit 42 and what Wipro 2024 reports say.") == ["wipro"]


@pytest.mark.parametrize(
    "name",
    [
        *["Strengths", "Weaknesses", "Compare", "Limitations"],
        *["Managed Security Service Providers", "Security Service Providers"],
        *["Indian BFSI", "Reserve Bank", "Reserve Bank of India", "SWIFT", "SaaS", "PaaS"],
        *["Incident Response", "Digital Forensics", "DFIR", "Insurance", "Enterprise"],
        *["Service", "Strong", "Total", "Tier-1", "Big Four", "Evaluation Criteria"],
    ],
)
def test_a_label_a_field_term_a_sector_a_regulator_or_a_standard_is_not_a_brand(
    name: str,
) -> None:
    assert brand_key(name) is None


def test_a_sentence_start_name_is_whole_when_its_first_word_is_not_common() -> None:
    # `Sify` and `Tata` are not words the answer writes in lower case: they are part of the name
    text = (
        "Sify Technologies runs a SOC. Tata Communications runs one too. Palo Alto Networks leads."
    )

    assert _keys(text) == ["sify technologies", "tata communications", "palo alto networks"]


def test_the_first_word_of_a_sentence_start_run_goes_when_it_is_a_common_word() -> None:
    # `Cloud` and `Managed` are words (the answer writes them in lower case): dropped, and what is
    # left is a lone company suffix, which is not a name
    text = "Cloud Security is key; cloud tools and managed services help. Managed Services grow."

    assert _keys(text) == []


def test_an_opening_verb_or_word_is_dropped_before_the_name_it_leads() -> None:
    assert _keys("Pick Wipro or Infosys. Consider Zscaler.") == [
        "wipro",
        "infosys",
        "zscaler",
    ]


def test_a_bold_numbered_line_on_its_own_is_a_list_lead_without_its_number_or_abbreviation() -> (
    None
):
    text = "\n\n**1\\. Tata Consultancy Services (TCS)**\n\n- Managed SOC and MDR services\n"

    (fact,) = discover_brands(text, [])

    assert (fact.brand_key, fact.display_name, fact.rule) == (
        "tata consultancy services",
        "Tata Consultancy Services",
        "list_lead",
    )


def test_a_name_in_a_table_cell_comes_out_whole() -> None:
    text = (
        "![Tata Consultancy Services (TCS)](   )\n"
        "| # | Provider | Size |\n|---|---|---|\n"
        "| 1 | Tata Consultancy Services (TCS) | Large IT services |\n"
    )

    assert _keys(text) == ["tata consultancy services"]


def test_the_name_after_a_sentence_opening_word_is_still_found() -> None:
    assert _keys("However Salesforce wins. Today Wipro Cyber Defence leads.") == [
        "salesforce",
        "wipro cyber defence",
    ]


def test_the_same_company_named_inside_a_sentence_is_found_whole() -> None:
    assert _keys("Banks pick Sify Technologies or Tata Communications.") == [
        "sify technologies",
        "tata communications",
    ]


def test_a_product_line_with_a_three_digit_number_keeps_its_brand() -> None:
    # Microsoft 365 and Office 365 name a brand and a product; Unit 42 (two digits) is a label
    text = "Banks run Microsoft 365 and Wipro. Teams use Office 365 or call Unit 42 for help."

    assert _keys(text) == ["microsoft", "wipro", "office"]
