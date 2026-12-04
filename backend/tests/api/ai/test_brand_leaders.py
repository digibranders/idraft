"""Ranking the brands of a scope: tracked entities and found names in one list (pure)."""

from __future__ import annotations

import uuid

from idraft.api.ai.brand_leaders import FoundCount, TrackedCount, leaders

OWN = uuid.UUID(int=1)
RIVAL = uuid.UUID(int=2)
WATCH = uuid.UUID(int=3)


def _tracked(answers_rec: tuple[int, int] = (10, 2)) -> list[TrackedCount]:
    return [
        TrackedCount(
            OWN, "Eventus Security", "own", answers=answers_rec[0], recommended=answers_rec[1]
        ),
        TrackedCount(RIVAL, "SISA", "competitor", answers=30, recommended=9),
        TrackedCount(WATCH, "Gartner", "watch", answers=4, recommended=0),
    ]


def _found(
    key: str, answers: int, recommended: int, prompts: int, *, listed: bool = False
) -> FoundCount:
    return FoundCount(key, key.title(), answers, recommended, prompts, listed)


def test_tracked_and_found_brands_are_one_list_ranked_by_the_measure_with_shares_of_the_total() -> (
    None
):
    result = leaders(
        _tracked(),
        [_found("wipro", 20, 5, 6), _found("tcs", 6, 1, 3)],
        measure="mentions",
        limit=10,
    )

    assert [(row.name, row.count, row.rank) for row in result.rows] == [
        ("SISA", 30, 1),
        ("Wipro", 20, 2),
        ("Eventus Security", 10, 3),
        ("Tcs", 6, 4),
        ("Gartner", 4, 5),
    ]
    assert result.total == 70
    assert [round(row.share, 4) for row in result.rows] == [0.4286, 0.2857, 0.1429, 0.0857, 0.0571]
    assert [row.kind for row in result.rows] == ["competitor", "other", "own", "other", "watch"]


def test_recommendations_rank_by_the_recommended_answers_and_drop_brands_with_none() -> None:
    result = leaders(_tracked(), [_found("wipro", 20, 5, 6)], measure="recommendations", limit=10)

    assert [(row.name, row.count) for row in result.rows] == [
        ("SISA", 9),
        ("Wipro", 5),
        ("Eventus Security", 2),
    ]
    assert result.total == 16


def test_the_list_is_cut_and_the_own_brand_comes_back_with_its_rank_over_the_whole_list() -> None:
    result = leaders(_tracked(), [_found("wipro", 20, 5, 6)], measure="mentions", limit=2)

    assert [row.name for row in result.rows] == ["SISA", "Wipro"]
    assert result.own is not None
    assert (result.own.name, result.own.rank, result.ranked) == ("Eventus Security", 3, 4)
    # The share is of every brand, not of the ten shown
    assert result.total == 64


def test_a_found_name_needs_a_list_lead_or_agreement_across_answers_and_prompts() -> None:
    result = leaders(
        [],
        [
            _found("listed once", 1, 0, 1, listed=True),
            _found("many answers one prompt", 9, 0, 1),
            _found("few answers", 2, 0, 2),
            _found("agreed", 3, 0, 2),
        ],
        measure="mentions",
        limit=10,
    )

    assert sorted(row.name for row in result.rows) == ["Agreed", "Listed Once"]


def test_a_product_joins_its_brand_when_the_brand_is_supported_too() -> None:
    result = leaders(
        [],
        [
            _found("hubspot", 10, 3, 5),
            _found("hubspot crm", 6, 2, 4),
            _found("zoho crm", 5, 1, 3),
        ],
        measure="mentions",
        limit=10,
    )

    assert [(row.name, row.count) for row in result.rows] == [("Hubspot", 16), ("Zoho Crm", 5)]


def test_the_own_brand_has_a_row_with_a_zero_count_and_the_list_may_be_empty() -> None:
    result = leaders(
        [TrackedCount(OWN, "Eventus Security", "own", 0, 0)], [], measure="mentions", limit=10
    )

    assert result.rows == []
    assert result.own is not None
    assert (result.own.count, result.own.share, result.total, result.ranked) == (0, 0.0, 0, 0)
