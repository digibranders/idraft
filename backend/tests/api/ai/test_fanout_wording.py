"""The rules that read a fan-out query's wording: pure functions, no database."""

from __future__ import annotations

from idraft.api.ai.fanout_wording import (
    added_word_counts,
    added_words,
    brand_counts,
    brands_named,
    words,
)

PROMPT = "Which managed security providers work in India?"


def test_words_split_on_punctuation_and_fold_case() -> None:
    assert words("Best SOC-as-a-service, 2026: don't miss!") == [
        "best",
        "soc",
        "as",
        "a",
        "service",
        "2026",
        "don't",
        "miss",
    ]


def test_added_words_leave_out_prompt_words_stop_words_and_short_words() -> None:
    query = "top managed security providers in India with pricing for an SMB"
    assert added_words(query, [PROMPT]) == ["top", "pricing", "smb"]


def test_added_words_keep_order_and_drop_repeats() -> None:
    assert added_words("pricing reviews pricing 2026 Reviews", [PROMPT]) == [
        "pricing",
        "reviews",
        "2026",
    ]


def test_added_words_count_a_word_any_prompt_has_as_known() -> None:
    assert added_words("security pricing reviews", [PROMPT, "Pricing of SOC tools"]) == ["reviews"]


def test_brand_matches_whole_words_only() -> None:
    names = {"sisa": ["SISA"], "wipro": ["Wipro"]}
    assert brands_named("sisal rope suppliers", names) == []
    assert brands_named("SISA vs wipro mdr", names) == ["sisa", "wipro"]


def test_brand_alias_of_two_words_matches() -> None:
    names = {"eventus": ["Eventus Security", "Eventus TechSol"], "inspira": ["Inspira Enterprise"]}
    assert brands_named("is eventus techsol better than inspira enterprise", names) == [
        "eventus",
        "inspira",
    ]
    assert brands_named("eventus pricing", names) == []


def test_brands_come_in_the_order_of_the_query() -> None:
    names = {"a": ["Alpha"], "b": ["Beta"]}
    assert brands_named("beta or alpha", names) == ["b", "a"]


def test_added_word_counts_rank_by_queries() -> None:
    rows = [
        ("security pricing 2026", 4, [PROMPT]),
        ("security pricing india", 1, [PROMPT]),
        ("security reviews 2026", 9, [PROMPT]),
    ]
    assert added_word_counts(rows, top=2) == [("2026", 2, 13), ("pricing", 2, 5)]


def test_brand_counts_count_a_query_once() -> None:
    names = {"own": ["Eventus"], "rival": ["Wipro"], "unseen": ["SISA"]}
    texts = ["eventus eventus pricing", "wipro vs eventus", "managed soc india"]
    assert brand_counts(texts, names, top=10) == [("own", 2), ("rival", 1)]
