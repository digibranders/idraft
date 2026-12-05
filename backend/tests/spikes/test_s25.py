"""S-25: the pure parts of the Bing checks (locations, languages, SERP answers, secrets). No
network."""

from __future__ import annotations

import base64
import json
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest

from idraft.providers.dataforseo.locations import ProviderLocation
from spikes import s25_bing_checks as s25

SERP = Path(__file__).resolve().parents[1] / "fixtures" / "dataforseo" / "serp"


def _loc(code: int, name: str, kind: str = "Country") -> ProviderLocation:
    return ProviderLocation(
        code=code, name=name, parent_code=None, country_iso="US", location_type=kind
    )


def _answer(result: list[dict[str, object]], status: int = 20000) -> bytes:
    return json.dumps(
        {
            "status_code": status,
            "status_message": "Ok." if status == 20000 else "Not Found.",
            "tasks": [{"status_code": status, "status_message": "Ok.", "result": result}],
        }
    ).encode()


def test_languages_are_read_by_code() -> None:
    content = _answer(
        [
            {"language_name": "English", "language_code": "en"},
            {"language_name": "Chinese (Simplified)", "language_code": "zh-Hans"},
        ]
    )
    assert s25.read_languages(content) == {"en": "English", "zh-Hans": "Chinese (Simplified)"}


def test_a_failed_language_answer_is_an_error_not_an_empty_list() -> None:
    with pytest.raises(ValueError, match="not a language list"):
        s25.read_languages(_answer([], status=40400))


def test_locations_split_into_same_differs_renumbered_and_one_sided() -> None:
    google = [
        _loc(2840, "United States"),
        _loc(1023191, "New York,New York,United States", "City"),
        _loc(2036, "Australia"),
        _loc(1007768, "Mumbai,Maharashtra,India", "City"),
        _loc(2124, "Canada"),
    ]
    bing = [
        _loc(2840, "United States"),
        _loc(1023191, "New York,New York,United States", "Region"),
        _loc(2036, "Australia (AU)"),
        _loc(9000001, "Mumbai,Maharashtra,India", "City"),
        _loc(9000002, "Atlantis"),
    ]

    compared = s25.compare_locations(bing, google)

    assert compared.same == (2840,)
    assert [(g.code, b.name) for g, b in compared.differs] == [
        (2036, "Australia (AU)"),
        (1023191, "New York,New York,United States"),
    ]
    assert [(g.code, b.code) for g, b in compared.renumbered] == [(1007768, 9000001)]
    assert [location.code for location in compared.bing_only] == [9000001, 9000002]
    assert [location.code for location in compared.google_only] == [2124, 1007768]


def test_stored_ids_without_a_bing_location() -> None:
    assert s25.without_bing([2840, 2124, 2124], [_loc(2840, "United States")]) == [2124]


def test_language_gaps_name_ours_bing_lacks_and_bing_codes_our_api_refuses() -> None:
    missing, refused = s25.language_gaps(["en", "hi", "de"], ["en", "de", "zh-Hans", "pt-BR"])
    assert missing == ["hi"]
    assert refused == ["pt-BR", "zh-Hans"]


def test_project_languages_match_the_web_list() -> None:
    repository = Path(__file__).resolve().parents[3]
    web = (repository / "apps/web/src/lib/format/language.ts").read_text()
    for code in s25.PROJECT_LANGUAGES:
        assert f"'{code}'," in web, code
    assert len(s25.PROJECT_LANGUAGES) == 20


def test_an_answer_holding_a_secret_is_refused_and_not_written(tmp_path: Path) -> None:
    login, password = "owner@example.com", "s3cret-pass"
    secrets = s25.secrets_of(login, password)
    basic = base64.b64encode(f"{login}:{password}".encode()).decode()

    assert s25.leaks(b'{"login": "owner@example.com"}', secrets)
    assert s25.leaks(basic.encode(), secrets)
    assert not s25.leaks(b'{"status_code": 20000}', secrets)
    with pytest.raises(s25.SecretInAnswerError):
        s25.keep(tmp_path / "a.json", b'{"x": "s3cret-pass"}', secrets)
    assert not (tmp_path / "a.json").exists()


def test_keep_writes_indented_json(tmp_path: Path) -> None:
    written = s25.keep(tmp_path / "b.json", b'{"a":1}', ())
    assert written == b'{\n "a": 1\n}\n'
    assert (tmp_path / "b.json").read_bytes() == written


def test_a_serp_answer_is_summarised() -> None:
    body = {
        "tasks": [
            {
                "status_code": 20000,
                "data": {"device": "mobile", "os": "android", "depth": 10},
                "result": [
                    {
                        "items": [
                            {"type": "ai_overview", "markdown": "x", "references": []},
                            {"type": "organic", "url": "https://a.example/"},
                            {"type": "hotels_pack"},
                            {"type": "organic", "url": "https://b.example/"},
                        ]
                    }
                ],
            }
        ]
    }

    summary = s25.summarize_serp(body)

    assert summary.item_types == ("ai_overview", "organic", "hotels_pack")
    assert summary.copilot
    assert summary.copilot_fields == ("markdown", "references", "type")
    assert summary.unmapped == ("hotels_pack",)
    assert summary.echo == {"device": "mobile", "os": "android", "depth": 10}


def test_the_google_fixtures_read_every_path_and_an_empty_answer_does_not() -> None:
    documents = [json.loads((SERP / name).read_text()) for name in ("serp_rich.json",)]
    assert s25.missing_reads(documents) == []
    assert "tasks[].result[].items[].type" in s25.missing_reads([{"tasks": []}])


def test_a_registry_entry_hashes_the_file_and_its_shape() -> None:
    text = b'{"tasks": [{"data": {"device": "desktop"}}]}\n'
    summary = s25.SerpSummary(
        item_types=("organic",),
        copilot=False,
        copilot_fields=(),
        unmapped=(),
        echo={"device": "desktop"},
    )
    entry = s25.registry_entry("live_advanced_x", text, summary, date(2026, 12, 5))
    assert entry["file"] == "bing/live_advanced_x.json"
    assert entry["source"] == "captured"
    assert entry["captured_at"] == "2026-12-05"
    assert len(str(entry["sha256"])) == 64
    assert entry["tags"] == ["device:desktop", "organic"]


def test_the_calls_stay_within_twelve_and_the_cap() -> None:
    assert len(s25.CALLS) <= 12
    assert len({call.name for call in s25.CALLS}) == len(s25.CALLS)
    assert sum((s25.price(call.depth) for call in s25.CALLS), Decimal(0)) == Decimal("0.026")
    assert {call.device for call in s25.CALLS} == {"desktop", "mobile"}


def test_a_bing_task_sends_only_the_fields_bing_takes() -> None:
    body = s25.body_of(s25.CALLS[1], 2840)
    assert body == {
        "keyword": "what is zero trust security",
        "location_code": 2840,
        "language_code": "en",
        "device": "mobile",
        "os": "android",
        "depth": 10,
    }


def test_a_spare_runs_only_while_its_feature_is_still_missing() -> None:
    spare = next(call for call in s25.CALLS if call.wants == "ai_overview")
    planned = next(call for call in s25.CALLS if not call.wants)
    assert s25.to_run(spare, set())
    assert not s25.to_run(spare, {"ai_overview"})
    assert s25.to_run(planned, {"ai_overview", "local_pack"})


def test_a_standard_page_costs_less_than_a_live_one() -> None:
    assert s25.price(10, standard=True) == Decimal("0.0006")
    assert s25.price(20, standard=True) == Decimal("0.0012")
    assert s25.price(10) == Decimal("0.002")


def test_the_recapture_plan_is_six_standard_and_two_live_calls() -> None:
    standard = [call for call in s25.RECAPTURE if call.queue == "standard"]
    assert len(standard) == 6
    assert len(s25.RECAPTURE) == 8
    assert len({call.name for call in s25.RECAPTURE}) == 8
    assert s25.recapture_total(s25.RECAPTURE) == Decimal("0.0076")


def test_a_standard_task_carries_the_priority_and_a_tag() -> None:
    call = s25.RECAPTURE[0]
    body = s25.post_body(call, 2840)
    assert body == {**s25.body_of(call, 2840), "priority": 1, "tag": "s25-std_us_zero_trust"}


def test_the_ready_list_is_read_into_ids() -> None:
    content = _answer([{"id": "a-1", "tag": "x"}, {"id": "b-2"}, {"no_id": 1}])
    assert s25.ready_ids(content) == {"a-1", "b-2"}
    assert s25.ready_ids(_answer([])) == set()
