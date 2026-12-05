"""The Bing parser (Bing design phase 2): organic results and Brands only, on real answers."""

from __future__ import annotations

import json
from collections.abc import Iterator, Mapping
from pathlib import Path
from typing import Any

import pytest

from idraft.providers.dataforseo.schema_hash import reads, schema_hash, schema_paths
from idraft.providers.dataforseo.serp_parse import BING_READS_PATHS, parse_serp

BING = Path(__file__).parents[2] / "fixtures" / "dataforseo" / "bing"
REGISTRIES = ("registry.json", "registry_recapture.json")


def _records() -> Iterator[Mapping[str, Any]]:
    for name in REGISTRIES:
        yield from json.loads((BING / name).read_text())["fixtures"]


def _document(record: Mapping[str, Any]) -> dict[str, Any]:
    loaded: dict[str, Any] = json.loads((BING.parent / record["file"]).read_text())
    return loaded


def test_each_bing_fixtures_schema_hash_matches_its_record() -> None:
    for record in _records():
        assert schema_hash(_document(record)) == record["schema_hash"], record["id"]


def test_every_path_the_bing_parser_reads_exists_in_the_fixtures() -> None:
    paths: set[str] = set()
    for record in _records():
        paths |= schema_paths(_document(record))
    found = frozenset(paths)
    missing = [path for path in BING_READS_PATHS if not reads(found, path)]
    assert missing == []


@pytest.mark.parametrize("record", list(_records()), ids=lambda r: r["id"])
def test_every_bing_fixture_parses_to_ranked_organic_results(record: Mapping[str, Any]) -> None:
    document = _document(record)
    serp = parse_serp(document, engine="bing")
    items = document["tasks"][0]["result"][0]["items"]
    organic = [item for item in items if item["type"] == "organic"]

    assert serp.engine == "bing"
    assert serp.organic, record["id"]
    assert [r.organic_rank for r in serp.organic] == sorted(r.organic_rank for r in serp.organic)
    assert serp.depth_returned == max(item["rank_group"] for item in organic)
    assert serp.ai_overview.state == "absent"
    assert {f.feature_type for f in serp.features} <= {"related_searches"}
    assert serp.request is not None


def test_a_mobile_answer_with_no_results_count_still_has_its_results() -> None:
    document = json.loads((BING / "live_advanced_us_mobile_copilot.json").read_text())
    assert document["tasks"][0]["result"][0]["se_results_count"] == 0

    serp = parse_serp(document, engine="bing")

    assert serp.se_results_count == 0
    assert len(serp.organic) >= 5
    assert "no_results" not in serp.warnings


def test_a_copilot_answer_and_an_unknown_block_are_kept_by_type_and_never_an_ai_overview() -> None:
    document = json.loads((BING / "task_get_advanced_std_us_iphone.json").read_text())
    items = document["tasks"][0]["result"][0]["items"]
    items.insert(
        0,
        {
            "type": "ai_overview",
            "rank_group": 1,
            "rank_absolute": 1,
            "markdown": "An answer.",
            "references": [{"url": "https://cited.example/"}],
        },
    )
    items.append({"type": "hotels_pack", "rank_group": 1, "rank_absolute": 40})

    serp = parse_serp(document, engine="bing")
    google = parse_serp(document)

    assert serp.ai_overview.state == "absent"
    assert [f.feature_type for f in serp.features] == ["other:ai_overview", "other:hotels_pack"]
    assert all(f.source_urls == () and f.payload is None for f in serp.features)
    assert google.ai_overview.state == "present"  # the same item on the Google path


def test_bing_no_search_results_parses_as_an_empty_answer() -> None:
    serp = parse_serp((BING / "task_get_advanced_no_results.json").read_bytes(), engine="bing")

    assert serp.engine == "bing"
    assert serp.organic == ()
    assert serp.warnings == ("no_results",)
    assert serp.request is not None
    assert serp.request.depth == 10
