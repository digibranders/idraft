# Bing Phase 0 Checks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Settle the open provider facts of the Bing design (`docs/superpowers/specs/2026-12-05-bing-search-design.md`, sections 4.3, 4.4, 5.1 and 6, phase 0) with real DataForSEO answers, saved as fixtures, and a findings report. No user-visible change, no migration, no Bing row, provider spend under 1 USD.

**Architecture:** One new test run module, `backend/spikes/s25_bing_checks.py`, in the place the repository keeps one-off provider runs (`backend/spikes/`, `docs/spikes/README.md`). It is not an operator command (`idraft/cli.py` is for commands run on the host against production) and not a worker job (`idraft/worker/sync_locations.py` writes the database). It has four commands: `lists` (free GETs), `stored` (read-only query of the local development database), `serps` (paid live Bing SERP calls) and `report` (offline, prints the comparison as markdown). Its pure functions are tested in `backend/tests/spikes/test_s25.py` with no network, the way `tests/spikes/test_s20.py` tests S-20. It reuses `spikes.common.live` (client and in-process call gate), `Budget`, `task_cost`, `first_result`, the Google location reader `read_locations`, and `schema_hash`. Nothing under `backend/src/idraft` changes.

**Tech Stack:** Python 3.13, `uv`, httpx through `DataForSeoClient`, asyncpg, pytest.

---

## Why

Design section 4.4 lists what is still open: whether Bing SERP location codes equal `core.locations` ids, the full Bing SERP language list, and the Bing keyword data location list. Section 5.1 item 5 waits on the first answer to decide how `core.provider_location_map` holds a Bing value. Phase 2 needs real Bing SERP payloads to write its parser against. Today every DataForSEO fixture in the repository is Google, and `locations.json` (9 rows) and `locations-india-gulf.json` (3 rows) are hand-written samples, so they cannot answer the location question on their own. This plan therefore also fetches the full Google SERP location list (free) into the scratchpad as the real Google side.

## Rules for whoever executes this

- Work only in the worktree `/Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/bing-phase0` on branch `bing/phase-0-checks`. Do not touch the main checkout except to read the two env files named below. Never ship and never push to `main`.
- Run every command from `backend/` in the worktree unless a step says otherwise.
- Credentials. `DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD` live in `/Users/a12345/Desktop/AI/idraft/platform/backend/.env`. Load them only with `uv run --env-file /Users/a12345/Desktop/AI/idraft/platform/backend/.env ...`, so the values never appear on a command line, in shell history or in a log. Never `cat`, `grep`, `echo` or `source` that file. Never write a value to any file. The runner refuses to write any answer that holds the login, the password or their Basic auth string (`keep`, Task 1), and only prints file names, sizes and status codes.
- The `stored` command reads the development database as `migrator` through `/Users/a12345/Desktop/AI/idraft/platform/backend/.env.migrator`. It only runs `SELECT`. If the dev stack (`idraft-dev-*` containers) is not running, skip it: do not start, stop or restart Docker or Colima. Production is out of reach on purpose (AGENTS.md rule 6); say so in the findings.
- Paid calls happen only in Task 5, only once, with `--cap 0.10`. Expected spend is 0.018 USD, at most 0.026 USD (cost table below). If anything fails, read the output before calling again; never loop on paid calls.
- Machine load: one process at a time, no dev servers, no watchers. Tests serial and targeted: `uv run pytest -n 0 --no-cov tests/spikes/test_s25.py`. The tests need no Docker.
- When a task adds imports, run `uv run ruff check --fix spikes/s25_bing_checks.py` once so the import order is sorted, then the checks.
- Checks per code task: `uv run ruff check spikes/s25_bing_checks.py tests/spikes/test_s25.py`, `uv run ruff format --check spikes/s25_bing_checks.py tests/spikes/test_s25.py`, `uv run mypy spikes/s25_bing_checks.py tests/spikes/test_s25.py`, `uv run lint-imports`.
- Text you write (README files, findings, commit messages): no em dashes and no en dashes, short plain sentences. Check with `grep -nP '[\x{2013}\x{2014}]' <file>`; it must print nothing.
- Use the file tools to edit, not shell heredocs. Commit messages carry no attribution lines.
- Scratch folder: `S=/private/tmp/claude-501/s/442517516736/scratchpad/bing-phase0` (create it with `mkdir -p "$S"`). Agent shells do not keep variables between calls, so start every command block that uses `$S` with that `S=...` line. Large and uncommitted answers go there. Delete it at the end (Task 7).

## Cost table

Free calls cost 0. Live advanced Bing SERP: 0.002 USD per page of 10 results (design section 4.1). Depth 10 is one page, depth 20 two.

| Call | Kind | Depth | Runs | Cost USD |
|---|---|---|---|---|
| `GET /v3/serp/bing/locations` | free list | | always | 0 |
| `GET /v3/serp/bing/languages` | free list | | always | 0 |
| `GET /v3/keywords_data/bing/locations` | free list | | always | 0 |
| `GET /v3/keywords_data/bing/languages` | free list | | always | 0 |
| `GET /v3/serp/google/locations` | free list, scratch only | | always | 0 |
| `us_desktop_copilot` "what is zero trust security", US 2840, en, desktop | live advanced | 10 | always | 0.002 |
| `us_mobile_copilot` same, mobile | live advanced | 10 | always | 0.002 |
| `us_desktop_brand` "eventus security", US 2840, en, desktop | live advanced | 10 | always | 0.002 |
| `in_desktop_mssp` "managed security service provider", India 2356, en, desktop | live advanced | 20 | always | 0.004 |
| `city_desktop_local` "dentist", New York city (Bing code), en, desktop | live advanced | 10 | always | 0.002 |
| `city_mobile_mumbai` "cyber security company", Mumbai (Bing code), en, mobile | live advanced | 10 | always | 0.002 |
| `de_desktop` "was ist zero trust", Germany 2276, de, desktop | live advanced | 10 | always | 0.002 |
| `ae_desktop` "cyber security company dubai", UAE 2784, en, desktop | live advanced | 10 | always | 0.002 |
| `spare_copilot_1` "how does a vpn work", US, desktop | live advanced | 10 | only if no Copilot answer yet | 0.002 |
| `spare_copilot_2` "what is siem", US, desktop | live advanced | 10 | only if no Copilot answer yet | 0.002 |
| `spare_local_1` "pizza", New York city, desktop | live advanced | 10 | only if no local pack yet | 0.002 |
| `spare_local_2` "plumber", New York city, mobile | live advanced | 10 | only if no local pack yet | 0.002 |
| **Total** | | | | **0.018 planned, 0.026 at most** |

At most 12 paid calls. The runner refuses to start if the most it could spend passes the cap (`Budget.allow`), and charges what DataForSEO reports per task (`task_cost`).

## File structure

| File | Change | Responsibility |
|---|---|---|
| `backend/spikes/s25_bing_checks.py` | Create | The four commands and their pure helpers |
| `backend/tests/spikes/test_s25.py` | Create | The pure helpers, no network |
| `backend/tests/fixtures/dataforseo/bing/README.md` | Create | What was captured, when, from which endpoint, what was checked for secrets |
| `backend/tests/fixtures/dataforseo/bing/serp_locations.json` | Create (captured) | `GET /v3/serp/bing/locations` |
| `backend/tests/fixtures/dataforseo/bing/serp_languages.json` | Create (captured) | `GET /v3/serp/bing/languages` |
| `backend/tests/fixtures/dataforseo/bing/keywords_data_locations.json` | Create (captured) | `GET /v3/keywords_data/bing/locations` |
| `backend/tests/fixtures/dataforseo/bing/keywords_data_languages.json` | Create (captured) | `GET /v3/keywords_data/bing/languages` |
| `backend/tests/fixtures/dataforseo/bing/live_advanced_<name>.json` | Create (captured) | One live advanced Bing SERP answer per call |
| `backend/tests/fixtures/dataforseo/bing/registry.json` | Create | sha256, `schema_hash` and tags per SERP fixture, in the style of `serp/registry.json` |
| `backend/tests/fixtures/dataforseo/README.md` | Modify | One paragraph: `bing/` holds captured answers, see its README |
| `docs/superpowers/plans/2026-12-05-bing-phase-0-findings.md` | Create | The findings report |

---

### Task 1: The pure helpers and their tests

**Files:**
- Create: `backend/spikes/s25_bing_checks.py`
- Test: `backend/tests/spikes/test_s25.py`

- [ ] **Step 1: Check the name is free**

```bash
ls spikes | grep s25; git log --all --oneline -- 'backend/spikes/s25*'
```

Expected: both print nothing. If `s25` exists anywhere, use the next free number in every path and command of this plan.

- [ ] **Step 2: Write the failing tests**

Create `backend/tests/spikes/test_s25.py`:

```python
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
```

- [ ] **Step 3: Run them and see them fail**

```bash
uv run pytest -n 0 --no-cov tests/spikes/test_s25.py -q
```

Expected: FAIL at collection with `ModuleNotFoundError: No module named 'spikes.s25_bing_checks'`.

- [ ] **Step 4: Write the module**

Create `backend/spikes/s25_bing_checks.py`:

```python
"""S-25: the Bing checks before any Bing row exists (docs/superpowers/specs/
2026-12-05-bing-search-design.md, phase 0).

Fetches DataForSEO's free Bing location and language lists, compares them with the Google list
and the locations the development database holds, and keeps a few live Bing SERP answers as
fixtures. Answers are written only when they hold no credential. From `backend/`, with
ENV the main checkout's `backend/.env` (and `backend/.env.migrator` for `stored`):

    uv run --env-file ENV python -m spikes.s25_bing_checks lists --scratch DIR
    uv run --env-file ENV python -m spikes.s25_bing_checks stored --scratch DIR
    uv run --env-file ENV python -m spikes.s25_bing_checks serps --cap 0.10
    uv run python -m spikes.s25_bing_checks report --scratch DIR
"""

from __future__ import annotations

import base64
import hashlib
import json
import math
import os
import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Any, Final

from idraft.providers.dataforseo.locations import ProviderLocation
from idraft.providers.dataforseo.schema_hash import reads, schema_hash, schema_paths
from idraft.providers.dataforseo.serp_parse import FEATURE_TYPES, READS_PATHS
from spikes.common import first_result

DATAFORSEO_FIXTURES: Final = (
    Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "dataforseo"
)
FIXTURES: Final = DATAFORSEO_FIXTURES / "bing"
LISTS: Final = {
    "serp_locations": "/v3/serp/bing/locations",
    "serp_languages": "/v3/serp/bing/languages",
    "keywords_data_locations": "/v3/keywords_data/bing/locations",
    "keywords_data_languages": "/v3/keywords_data/bing/languages",
}
GOOGLE_LIST: Final = "google_serp_locations.json"  # scratch only: too large to commit
LIVE_PATH: Final = "/v3/serp/bing/organic/live/advanced"
# A list larger than this goes to the scratch folder, not the fixtures; the owner decides.
MAX_FIXTURE_BYTES: Final = 5_000_000
PAGE_PRICE: Final = Decimal("0.002")  # live, per 10 results (design section 4.1)
# `LANGUAGE_CODES` of apps/web/src/lib/format/language.ts: what the forms offer.
PROJECT_LANGUAGES: Final = (
    "en", "de", "fr", "es", "it", "nl", "pt", "sv", "da", "no",
    "fi", "pl", "cs", "tr", "ru", "ar", "hi", "ja", "ko", "zh",
)
_API_LANGUAGE: Final = re.compile(r"^[a-z]{2}$")  # `LanguageCode`, api/schemas/common.py
_OK: Final = 20000
NEW_YORK: Final = "New York,New York,United States"
MUMBAI: Final = "Mumbai,Maharashtra,India"
STORED_SQL: Final = {
    "locations": "SELECT id FROM core.locations",
    "map_differs": (
        "SELECT location_id FROM core.provider_location_map "
        "WHERE provider_code = 'dataforseo' AND provider_value <> location_id::text"
    ),
    "used_locations": (
        "SELECT location_id FROM seo.tracked_keywords UNION "
        "SELECT default_location_id FROM core.projects WHERE default_location_id IS NOT NULL"
    ),
    "used_languages": (
        "SELECT language_code FROM seo.tracked_keywords UNION "
        "SELECT language_code FROM seo.keywords UNION "
        "SELECT default_language_code FROM core.projects WHERE default_language_code IS NOT NULL"
    ),
}


class SecretInAnswerError(RuntimeError):
    """An answer holds a credential, so it is not written."""


@dataclass(frozen=True, slots=True)
class LocationComparison:
    same: tuple[int, ...]  # codes in both, same name and type
    differs: tuple[tuple[ProviderLocation, ProviderLocation], ...]  # (google, bing), same code
    renumbered: tuple[tuple[ProviderLocation, ProviderLocation], ...]  # same name, other code
    bing_only: tuple[ProviderLocation, ...]
    google_only: tuple[ProviderLocation, ...]


@dataclass(frozen=True, slots=True)
class SerpSummary:
    item_types: tuple[str, ...]  # in order of first appearance
    copilot: bool  # an `ai_overview` item in this first answer
    copilot_fields: tuple[str, ...]
    unmapped: tuple[str, ...]  # no entry in FEATURE_TYPES: would be stored as `other:<type>`
    echo: Mapping[str, Any]  # tasks[0].data


@dataclass(frozen=True, slots=True)
class Call:
    name: str
    keyword: str
    location: int | str  # a code, or a Bing location name looked up in the Bing list
    language: str
    device: str
    os: str
    depth: int = 10
    wants: str = ""  # a spare: runs only while no answer has shown this item type


_DESKTOP: Final = ("desktop", "windows")
_MOBILE: Final = ("mobile", "android")
_COPILOT: Final = "ai_overview"
_LOCAL: Final = "local_pack"
CALLS: Final = (
    Call("us_desktop_copilot", "what is zero trust security", 2840, "en", *_DESKTOP),
    Call("us_mobile_copilot", "what is zero trust security", 2840, "en", *_MOBILE),
    Call("us_desktop_brand", "eventus security", 2840, "en", *_DESKTOP),
    Call("in_desktop_mssp", "managed security service provider", 2356, "en", *_DESKTOP, 20),
    Call("city_desktop_local", "dentist", NEW_YORK, "en", *_DESKTOP),
    Call("city_mobile_mumbai", "cyber security company", MUMBAI, "en", *_MOBILE),
    Call("de_desktop", "was ist zero trust", 2276, "de", *_DESKTOP),
    Call("ae_desktop", "cyber security company dubai", 2784, "en", *_DESKTOP),
    Call("spare_copilot_1", "how does a vpn work", 2840, "en", *_DESKTOP, wants=_COPILOT),
    Call("spare_copilot_2", "what is siem", 2840, "en", *_DESKTOP, wants=_COPILOT),
    Call("spare_local_1", "pizza", NEW_YORK, "en", *_DESKTOP, wants=_LOCAL),
    Call("spare_local_2", "plumber", NEW_YORK, "en", *_MOBILE, wants=_LOCAL),
)


def secrets_of(login: str, password: str) -> tuple[str, ...]:
    """The strings no kept answer may hold: the login, the password, their Basic auth value."""
    if not login or not password:
        return ()
    basic = base64.b64encode(f"{login}:{password}".encode()).decode()
    return (login, password, basic)


def leaks(content: bytes, secrets: Iterable[str]) -> bool:
    return any(secret.encode() in content for secret in secrets if secret)


def keep(path: Path, content: bytes, secrets: Sequence[str]) -> bytes:
    """Write an answer as indented JSON; refuse, writing nothing, if it holds a credential."""
    text = (json.dumps(json.loads(content), indent=1, ensure_ascii=False) + "\n").encode()
    if leaks(content, secrets) or leaks(text, secrets):
        raise SecretInAnswerError(f"{path.name} holds a credential; not written")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text)
    return text


def read_languages(content: bytes) -> dict[str, str]:
    """Code to name, from a DataForSEO language list answer."""
    body = json.loads(content)
    task = (body.get("tasks") or [None])[0]
    answered = body.get("status_code") == _OK and isinstance(task, dict)
    if not answered or task.get("status_code") != _OK:
        raise ValueError(f"not a language list: {body.get('status_message')!r}")
    return {
        str(entry["language_code"]): str(entry.get("language_name"))
        for entry in task.get("result") or []
        if isinstance(entry, dict) and "language_code" in entry
    }


def compare_locations(
    bing: Sequence[ProviderLocation], google: Sequence[ProviderLocation]
) -> LocationComparison:
    by_bing = {location.code: location for location in bing}
    by_google = {location.code: location for location in google}
    both = sorted(by_bing.keys() & by_google.keys())

    def alike(code: int) -> bool:
        return (by_bing[code].name, by_bing[code].location_type) == (
            by_google[code].name,
            by_google[code].location_type,
        )

    bing_only = tuple(by_bing[code] for code in sorted(by_bing.keys() - by_google.keys()))
    google_only = tuple(by_google[code] for code in sorted(by_google.keys() - by_bing.keys()))
    google_by_name = {location.name: location for location in google_only}
    return LocationComparison(
        same=tuple(code for code in both if alike(code)),
        differs=tuple((by_google[code], by_bing[code]) for code in both if not alike(code)),
        renumbered=tuple(
            (google_by_name[location.name], location)
            for location in bing_only
            if location.name in google_by_name
        ),
        bing_only=bing_only,
        google_only=google_only,
    )


def without_bing(ids: Iterable[int], bing: Sequence[ProviderLocation]) -> list[int]:
    return sorted(set(ids) - {location.code for location in bing})


def language_gaps(ours: Iterable[str], bing: Iterable[str]) -> tuple[list[str], list[str]]:
    """Our codes Bing does not list, and Bing codes our API would refuse."""
    codes = set(bing)
    return sorted(set(ours) - codes), sorted(c for c in codes if not _API_LANGUAGE.match(c))


def summarize_serp(body: Mapping[str, Any]) -> SerpSummary:
    items = [item for item in first_result(body).get("items") or [] if isinstance(item, dict)]
    types = tuple(dict.fromkeys(str(item.get("type")) for item in items))
    copilot = next((item for item in items if item.get("type") == "ai_overview"), None)
    tasks = body.get("tasks") or [{}]
    return SerpSummary(
        item_types=types,
        copilot=copilot is not None,
        copilot_fields=tuple(sorted(copilot)) if copilot is not None else (),
        unmapped=tuple(t for t in types if t != "organic" and t not in FEATURE_TYPES),
        echo=dict(tasks[0].get("data") or {}),
    )


def missing_reads(documents: Iterable[Any]) -> list[str]:
    """The Google parser's paths no document holds."""
    union: set[str] = set()
    for document in documents:
        union |= schema_paths(document)
    paths = frozenset(union)
    return [path for path in READS_PATHS if not reads(paths, path)]


def registry_entry(
    name: str, text: bytes, summary: SerpSummary, captured: date
) -> dict[str, object]:
    return {
        "id": name,
        "file": f"bing/{name}.json",
        "provider": "dataforseo",
        "captured_at": captured.isoformat(),
        "source": "captured",
        "sha256": hashlib.sha256(text).hexdigest(),
        "schema_hash": schema_hash(json.loads(text)),
        "tags": [f"device:{summary.echo.get('device')}", *summary.item_types],
    }


def price(depth: int) -> Decimal:
    return PAGE_PRICE * math.ceil(depth / 10)


def to_run(call: Call, seen: set[str]) -> bool:
    return not call.wants or call.wants not in seen


def body_of(call: Call, location_code: int) -> dict[str, object]:
    """A Bing task: only the fields Bing takes (design section 4.4). No Google flags."""
    return {
        "keyword": call.keyword,
        "location_code": location_code,
        "language_code": call.language,
        "device": call.device,
        "os": call.os,
        "depth": call.depth,
    }


def code_named(locations: Sequence[ProviderLocation], name: str) -> int:
    for location in locations:
        if location.name == name:
            return location.code
    raise SystemExit(f"no Bing location named {name!r}: fix the name in CALLS")


def _secrets() -> tuple[str, ...]:
    return secrets_of(
        os.environ.get("DATAFORSEO_LOGIN", "").strip(), os.environ.get("DATAFORSEO_PASSWORD", "")
    )
```

The commands (`lists`, `stored`, `serps`, `report`) and `main` come in Tasks 2 to 6. Each of those tasks names the imports it adds, so that `ruff` never sees an unused import. The repository's ruff rules ban `print` (T20) and lines over 100 characters (E501): every output line goes through `say`, and `ruff format` does not shorten long strings, so split them by hand if `ruff check` reports E501.

- [ ] **Step 5: Run the tests**

```bash
uv run pytest -n 0 --no-cov tests/spikes/test_s25.py -q
```

Expected: all PASS. If `test_the_google_fixtures_read_every_path_and_an_empty_answer_does_not` fails because `serp_rich.json` alone lacks a path, load the union of the three files in `serp/registry.json` instead (that is the set the existing gold test uses).

- [ ] **Step 6: Checks and commit**

```bash
uv run ruff check spikes/s25_bing_checks.py tests/spikes/test_s25.py && uv run ruff format spikes/s25_bing_checks.py tests/spikes/test_s25.py && uv run ruff format --check spikes/s25_bing_checks.py tests/spikes/test_s25.py && uv run mypy spikes/s25_bing_checks.py tests/spikes/test_s25.py && uv run lint-imports
git add spikes/s25_bing_checks.py tests/spikes/test_s25.py
git commit -m "S-25 Bing checks: location, language and SERP answer helpers with tests"
```

Expected: every check clean. `ruff format` may rewrap the long `CALLS` lines; that is expected.

### Task 2: Fetch the free lists

**Files:**
- Modify: `backend/spikes/s25_bing_checks.py`
- Create (captured): `backend/tests/fixtures/dataforseo/bing/serp_locations.json`, `serp_languages.json`, `keywords_data_locations.json`, `keywords_data_languages.json`

- [ ] **Step 1: Add the `lists` command and `main`**

Add these imports: `import argparse`; `from idraft.providers.contract import ProviderCallError`; `from idraft.providers.dataforseo.locations import LOCATIONS_PATH, ProviderLocation`; and `live, run, say` to the `spikes.common` import. Then append to `s25_bing_checks.py`:

```python
async def _lists(scratch: Path) -> None:
    secrets = _secrets()
    async with live() as api:
        for name, path in LISTS.items():
            try:
                answered = await api.client.call("GET", path)
            except ProviderCallError as error:
                say(f"{name}: the call failed: {error.error.kind.value}")
                continue
            envelope = answered.envelope
            size = len(keep(scratch / f"{name}.json", answered.content, secrets))
            fits = size <= MAX_FIXTURE_BYTES
            if fits:
                keep(FIXTURES / f"{name}.json", answered.content, secrets)
            where = "the fixtures" if fits else "the scratch folder only (too large)"
            say(f"{name}: status {envelope.status_code} {envelope.status_message!r}")
            say(f"{name}: {size} bytes, kept in {where}")
        google = await api.client.call("GET", LOCATIONS_PATH)
        size = len(keep(scratch / GOOGLE_LIST, google.content, secrets))
        say(f"google serp locations: {size} bytes, scratch only")


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m spikes.s25_bing_checks")
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("lists", "stored", "report"):
        commands.add_parser(name).add_argument("--scratch", type=Path, required=True)
    serps = commands.add_parser("serps")
    serps.add_argument("--cap", type=Decimal, required=True)
    serps.add_argument("--scratch", type=Path, required=True)
    arguments = parser.parse_args()
    if arguments.command == "lists":
        run(lambda: _lists(arguments.scratch))
    elif arguments.command == "stored":
        run(lambda: _stored(arguments.scratch))
    elif arguments.command == "serps":
        run(lambda: _serps(arguments.cap, arguments.scratch))
    else:
        _report(arguments.scratch)


if __name__ == "__main__":
    main()
```

`_stored`, `_serps` and `_report` are added in Tasks 3, 5 and 6. To keep mypy clean now, add these three stubs right above `main` and replace each in its task:

```python
async def _stored(scratch: Path) -> None:
    raise SystemExit(f"stored ({scratch}): added in Task 3")


async def _serps(cap: Decimal, scratch: Path) -> None:
    raise SystemExit(f"serps ({cap}, {scratch}): added in Task 5")


def _report(scratch: Path) -> None:
    raise SystemExit(f"report ({scratch}): added in Task 6")
```

- [ ] **Step 2: Checks**

```bash
uv run ruff check spikes/s25_bing_checks.py && uv run ruff format --check spikes/s25_bing_checks.py && uv run mypy spikes/s25_bing_checks.py && uv run pytest -n 0 --no-cov tests/spikes/test_s25.py -q
```

Expected: clean, tests PASS.

- [ ] **Step 3: Run it (free calls)**

```bash
S=/private/tmp/claude-501/s/442517516736/scratchpad/bing-phase0 && mkdir -p "$S"
uv run --env-file /Users/a12345/Desktop/AI/idraft/platform/backend/.env python -m spikes.s25_bing_checks lists --scratch "$S"
```

Expected: five lines, one per list, each with status `20000 'Ok.'` and a byte count. A list that answers with another status (possible for `keywords_data/bing/languages`) is a finding, not a failure: copy the printed line into the findings notes. If a Bing list was too large for the fixtures, stop and ask the owner whether to commit it, commit a trimmed copy, or keep only the scratch copy.

- [ ] **Step 4: Check the shape against the Google reader**

```bash
uv run python -c "
from pathlib import Path
from idraft.providers.dataforseo.locations import read_locations
for name in ('serp_locations', 'keywords_data_locations'):
    path = Path('$S') / f'{name}.json'
    try:
        listed = read_locations(path.read_bytes())
        print(name, len(listed.locations), 'read,', listed.skipped, 'skipped')
    except Exception as error:
        print(name, 'not read:', type(error).__name__, error)
"
python3 -c "
import json, sys
for name in ('serp_locations', 'keywords_data_locations', 'serp_languages', 'keywords_data_languages'):
    try:
        body = json.load(open('$S/' + name + '.json'))
        first = (body['tasks'][0].get('result') or [None])[0]
        print(name, sorted(first) if isinstance(first, dict) else first)
    except Exception as error:
        print(name, 'no entry:', type(error).__name__)
"
```

Expected: the field names of the first entry of each list, and for the two location lists a count with `0 skipped`. Note in the findings: the field names, and whether `read_locations` reads each list with 0 skipped (same shape as Google) or not (a different shape: name the fields that differ). Do not change `read_locations`.

- [ ] **Step 5: Look for secrets the hard way, without printing them**

```bash
uv run --env-file /Users/a12345/Desktop/AI/idraft/platform/backend/.env python -c "
from pathlib import Path
from spikes.s25_bing_checks import FIXTURES, _secrets, leaks
bad = [p.name for p in FIXTURES.glob('*.json') if leaks(p.read_bytes(), _secrets())]
print('clean' if not bad else bad)
"
```

Expected: `clean`.

- [ ] **Step 6: Commit**

```bash
git add spikes/s25_bing_checks.py tests/fixtures/dataforseo/bing/*.json
git commit -m "S-25 Bing checks: the free Bing location and language lists, captured"
```

### Task 3: The locations and languages the development database holds

**Files:**
- Modify: `backend/spikes/s25_bing_checks.py`

- [ ] **Step 1: Is the dev database up?**

```bash
docker ps --format '{{.Names}}' 2>/dev/null | grep idraft-dev || echo "dev stack not running"
```

If it prints `dev stack not running` (or Docker is not reachable), skip Steps 2 to 4 and write "Dev database not read: the dev stack was not running" in the findings. Do not start it.

- [ ] **Step 2: Replace the `_stored` stub**

Add the imports `import asyncpg` and `from idraft.config.settings import load_migrator_settings`, then:

```python
async def _stored(scratch: Path) -> None:
    """Read-only: the ids and codes the development database holds, into the scratch folder."""
    settings = load_migrator_settings()
    try:
        connection = await asyncpg.connect(settings.asyncpg_dsn, timeout=10)
    except (OSError, asyncpg.PostgresError) as error:
        raise SystemExit(f"the database could not be read: {type(error).__name__}") from None
    try:
        stored = {
            name: sorted(str(value) for (value,) in await connection.fetch(sql))
            for name, sql in STORED_SQL.items()
        }
    finally:
        await connection.close()
    (scratch / "stored.json").write_text(json.dumps(stored, indent=1) + "\n")
    say(", ".join(f"{name}: {len(values)}" for name, values in stored.items()))
```

Ids are written as strings so one JSON shape holds both ids and language codes; `_report` turns location ids back into `int`.

- [ ] **Step 3: Checks, then run it**

```bash
uv run ruff check spikes/s25_bing_checks.py && uv run ruff format --check spikes/s25_bing_checks.py && uv run mypy spikes/s25_bing_checks.py
uv run --env-file /Users/a12345/Desktop/AI/idraft/platform/backend/.env.migrator python -m spikes.s25_bing_checks stored --scratch "$S"
```

Expected: one line of four counts. Note them. If `locations` is about the size of the full Google list, the dev database was synced from DataForSEO; if it is 9 or 12, it was filled from the sample fixtures, and the full Google list in the scratch folder is the real Google side. `map_differs` is expected to be 0, because the sync writes `provider_value = str(location_id)` (`backend/src/idraft/collectors/locations.py`, `_write_map`).

- [ ] **Step 4: Commit**

```bash
git add spikes/s25_bing_checks.py
git commit -m "S-25 Bing checks: read the stored locations and languages of the dev database"
```

### Task 4: Pick the city codes and the German language code from the Bing lists

**Files:**
- Modify: `backend/spikes/s25_bing_checks.py` (only the `NEW_YORK`, `MUMBAI` constants or the `de` code in `CALLS`, if needed)

- [ ] **Step 1: Find the names Bing uses**

```bash
S=/private/tmp/claude-501/s/442517516736/scratchpad/bing-phase0
python3 -c "
import json
body = json.load(open('$S/serp_locations.json'))
for entry in body['tasks'][0]['result']:
    if entry['location_name'].startswith(('New York', 'Mumbai')):
        print(entry)
body = json.load(open('$S/serp_languages.json'))
print([e for e in body['tasks'][0]['result'] if e['language_code'].startswith('de') or e['language_name'] == 'German'])
"
```

Expected: a City entry for New York and one for Mumbai, and the German entry. If the names differ from `NEW_YORK` and `MUMBAI`, change the constants to the Bing names. If Bing has no city entry for either, pick the closest City in the same country, change the constant, and record the change in the findings. If German's code is not `de`, change it in the `de_desktop` call. If the Bing list has no City type at all, drop the two city calls and the two `spare_local` calls, and record "no city level in the Bing SERP list" as a contradiction of design 4.4.

- [ ] **Step 2: Tests and commit (only if something changed)**

```bash
uv run pytest -n 0 --no-cov tests/spikes/test_s25.py -q
git add spikes/s25_bing_checks.py
git commit -m "S-25 Bing checks: use the Bing names for the city calls"
```

If calls were dropped, update `test_the_calls_stay_within_twelve_and_the_cap` to the new total first and see it fail, then pass.

### Task 5: Capture the Bing SERP answers (paid, at most 0.026 USD)

**Files:**
- Modify: `backend/spikes/s25_bing_checks.py`
- Create (captured): `backend/tests/fixtures/dataforseo/bing/live_advanced_<name>.json`, `backend/tests/fixtures/dataforseo/bing/registry.json`

- [ ] **Step 1: Replace the `_serps` stub**

Add the imports: `from datetime import UTC, date, datetime` (replacing `from datetime import date`); `from idraft.providers.dataforseo.serp import LIVE_FAMILY`; `read_locations` to the `locations` import; `Budget, task_cost` to the `spikes.common` import. Then:

```python
async def _serps(cap: Decimal, scratch: Path) -> None:
    budget = Budget(cap=cap)
    budget.allow(sum((price(call.depth) for call in CALLS), Decimal(0)))  # spares included
    # The scratch copy always exists; the fixtures copy only when the list fits (MAX_FIXTURE_BYTES).
    bing = read_locations((scratch / "serp_locations.json").read_bytes()).locations
    # Every name is looked up before the first paid call, so a wrong name costs nothing.
    codes = {
        call.name: call.location
        if isinstance(call.location, int)
        else code_named(bing, call.location)
        for call in CALLS
    }
    secrets = _secrets()
    seen: set[str] = set()
    entries: list[dict[str, object]] = []
    async with live() as api:
        for call in CALLS:
            if not to_run(call, seen):
                continue
            body = [body_of(call, codes[call.name])]
            try:
                answered = await api.client.call(
                    "POST", LIVE_PATH, family=LIVE_FAMILY, sending=True, body=body
                )
            except ProviderCallError as error:
                budget.charge(None, fallback=price(call.depth))  # it may have been paid for
                say(f"{call.name}: the call failed: {error.error.kind.value}")
                continue
            answer = json.loads(answered.content)
            budget.charge(task_cost(answer), fallback=price(call.depth))
            task = (answer.get("tasks") or [{}])[0]
            if answer.get("status_code") != _OK or task.get("status_code") != _OK:
                status = f"{task.get('status_code')} {task.get('status_message')!r}"
                say(f"{call.name}: status {status}")
                continue
            name = f"live_advanced_{call.name}"
            text = keep(FIXTURES / f"{name}.json", answered.content, secrets)
            summary = summarize_serp(answer)
            seen.update(summary.item_types)
            entries.append(registry_entry(name, text, summary, datetime.now(UTC).date()))
            say(f"{call.name}: {', '.join(summary.item_types)}; Copilot: {summary.copilot}")
    registry = {"endpoint": "serp/bing/organic/live/advanced", "fixtures": entries}
    (FIXTURES / "registry.json").write_text(json.dumps(registry, indent=2) + "\n")
    say(f"spent ${budget.spent} of a ${budget.cap} cap")
```

- [ ] **Step 2: Checks**

```bash
uv run ruff check spikes/s25_bing_checks.py && uv run ruff format --check spikes/s25_bing_checks.py && uv run mypy spikes/s25_bing_checks.py && uv run pytest -n 0 --no-cov tests/spikes/test_s25.py -q
```

Expected: clean, PASS.

- [ ] **Step 3: Run it, once**

```bash
S=/private/tmp/claude-501/s/442517516736/scratchpad/bing-phase0
uv run --env-file /Users/a12345/Desktop/AI/idraft/platform/backend/.env python -m spikes.s25_bing_checks serps --cap 0.10 --scratch "$S"
```

Expected: one line per call that ran (8 to 12), each listing its item types, then `spent $0.0xx of a $0.10 cap` with xx at most 026. Copy the output into the findings notes. Do not run it again. If a planned call fails, record it; do not retry by hand.

How to read the Copilot result: if no answer holds an `ai_overview` item after the planned and spare calls, that is inconclusive (Bing may simply not have shown Copilot for these queries), not proof against design 4.4. Write it so in the findings.

- [ ] **Step 4: Secrets and size**

```bash
uv run --env-file /Users/a12345/Desktop/AI/idraft/platform/backend/.env python -c "
from spikes.s25_bing_checks import FIXTURES, _secrets, leaks
bad = [p.name for p in FIXTURES.glob('*.json') if leaks(p.read_bytes(), _secrets())]
print('clean' if not bad else bad)
"
du -h tests/fixtures/dataforseo/bing/*.json
```

Expected: `clean`; each SERP file a few tens of KB.

- [ ] **Step 5: Commit**

```bash
git add spikes/s25_bing_checks.py tests/fixtures/dataforseo/bing/live_advanced_*.json tests/fixtures/dataforseo/bing/registry.json
git commit -m "S-25 Bing checks: live Bing SERP answers captured as fixtures with their registry"
```

### Task 6: The comparison report

**Files:**
- Modify: `backend/spikes/s25_bing_checks.py`

- [ ] **Step 1: Replace the `_report` stub**

Add the imports `import importlib`, `from collections import Counter`, and `LocationListError` to the `locations` import. Then replace the stub with:

```python
_SHOWN: Final = 50  # rows printed per list; the counts are always whole


def _named(location: ProviderLocation) -> str:
    return f"{location.code} {location.name} ({location.location_type})"


def _by_type(locations: Iterable[ProviderLocation]) -> str:
    counts = Counter(location.location_type for location in locations)
    return ", ".join(f"{kind} {count}" for kind, count in counts.most_common()) or "none"


def _listed(values: Iterable[str]) -> str:
    return ", ".join(values) or "none"


def _report(scratch: Path) -> None:
    google = read_locations((scratch / GOOGLE_LIST).read_bytes()).locations
    by_google = {location.code: location for location in google}
    samples = [
        location
        for name in ("locations.json", "locations-india-gulf.json")
        for location in read_locations((DATAFORSEO_FIXTURES / name).read_bytes()).locations
    ]
    stored_path = scratch / "stored.json"
    stored: dict[str, list[str]] = (
        json.loads(stored_path.read_text()) if stored_path.exists() else {}
    )
    say("# S-25 comparison\n")
    say(f"Google SERP list: {len(google)} locations ({_by_type(google)}).")
    if not stored:
        say("Dev database not read: the full Google list stands in for `core.locations`.")
    for name in ("serp_locations", "keywords_data_locations"):
        _report_locations(name, scratch, google, by_google, samples, stored)
    for name in ("serp_languages", "keywords_data_languages"):
        _report_languages(name, stored)
    _report_serps()


def _report_locations(
    name: str,
    scratch: Path,
    google: Sequence[ProviderLocation],
    by_google: Mapping[int, ProviderLocation],
    samples: Sequence[ProviderLocation],
    stored: Mapping[str, list[str]],
) -> None:
    path = FIXTURES / f"{name}.json"
    if not path.exists():
        path = scratch / f"{name}.json"
    say(f"\n## Bing {name}\n")
    try:
        listed = read_locations(path.read_bytes())
    except (OSError, LocationListError) as error:
        say(f"Not read with the Google reader: {error}")
        return
    bing = listed.locations
    compared = compare_locations(bing, google)
    say(f"{len(bing)} locations ({_by_type(bing)}), {listed.skipped} entries skipped.\n")
    say(f"- Same code, name and type: {len(compared.same)}")
    say(f"- Same code, other name or type: {len(compared.differs)}")
    say(f"- Same name, other code: {len(compared.renumbered)}")
    say(f"- Only in Bing: {len(compared.bing_only)} ({_by_type(compared.bing_only)})")
    say(f"- Only in Google: {len(compared.google_only)} ({_by_type(compared.google_only)})")
    for title, pairs in (
        ("Same code, other name or type", compared.differs),
        ("Same name, other code", compared.renumbered),
    ):
        if pairs:
            say(f"\n### {title} (first {_SHOWN}), Google then Bing\n")
            for ours, theirs in pairs[:_SHOWN]:
                say(f"- {_named(ours)} / {_named(theirs)}")
    groups = {
        "sample fixtures": [location.code for location in samples],
        "dev database, all locations": [int(i) for i in stored.get("locations", [])],
        "dev database, locations in use": [int(i) for i in stored.get("used_locations", [])],
    }
    for title, ids in groups.items():
        missing = without_bing(ids, bing)
        known = [by_google[code] for code in missing if code in by_google]
        say(f"\n### Not in Bing: {title}\n")
        say(f"{len(missing)} of {len(set(ids))} ({_by_type(known)})")
        for code in missing[:_SHOWN]:
            say(f"- {_named(by_google[code]) if code in by_google else code}")


def _report_languages(name: str, stored: Mapping[str, list[str]]) -> None:
    say(f"\n## Bing {name}\n")
    try:
        languages = read_languages((FIXTURES / f"{name}.json").read_bytes())
    except (OSError, ValueError) as error:
        say(f"Not read: {error}")
        return
    say(f"{len(languages)} languages: {_listed(sorted(languages))}\n")
    from_web, refused = language_gaps(PROJECT_LANGUAGES, languages)
    from_db, _ = language_gaps(stored.get("used_languages", []), languages)
    say(f"- Not in Bing, from the web form list: {_listed(from_web)}")
    say(f"- Not in Bing, from the dev database: {_listed(from_db)}")
    say(f"- Bing codes our API refuses (not two lower-case letters): {_listed(refused)}")


def _report_serps() -> None:
    say("\n## Bing SERP answers\n")
    registry_path = FIXTURES / "registry.json"
    if not registry_path.exists():
        say("None captured.")
        return
    records = json.loads(registry_path.read_text())["fixtures"]
    documents = [
        json.loads((DATAFORSEO_FIXTURES / record["file"]).read_text()) for record in records
    ]
    migration = importlib.import_module("idraft.db.migrations.versions.0013_rank_collection")
    seeded = {code for code, _label, _ownable in migration._FEATURE_TYPES}
    google_live = DATAFORSEO_FIXTURES / "live" / "ai_overview_cites_site_not_organic.json"
    google_echo = set(summarize_serp(json.loads(google_live.read_text())).echo)
    say("| Fixture | Device | Item types | Copilot | Copilot fields | Unmapped |")
    say("|---|---|---|---|---|---|")
    seen: set[str] = set()
    echo: set[str] = set()
    for record, document in zip(records, documents, strict=True):
        summary = summarize_serp(document)
        seen.update(summary.item_types)
        echo.update(summary.echo)
        cells = [
            record["id"],
            str(summary.echo.get("device")),
            ", ".join(summary.item_types),
            "yes" if summary.copilot else "no",
            ", ".join(summary.copilot_fields),
            _listed(summary.unmapped),
        ]
        say("| " + " | ".join(cells) + " |")
    unmapped = sorted(seen - FEATURE_TYPES.keys() - {"organic"})
    unseeded = sorted({FEATURE_TYPES[t] for t in seen if t in FEATURE_TYPES} - seeded)
    say(f"\n- Types seen: {_listed(sorted(seen))}")
    say(f"- Types with no FEATURE_TYPES entry: {_listed(unmapped)}")
    say(f"- Mapped codes not seeded in seo.serp_feature_types: {_listed(unseeded)}")
    say(f"- Google parser paths missing from the Bing answers: {_listed(missing_reads(documents))}")
    say(f"- tasks[].data keys only in Bing: {_listed(sorted(echo - google_echo))}")
    google_only = _listed(sorted(google_echo - echo))
    say(f"- tasks[].data keys only in the Google live fixture: {google_only}")
```

If mypy reports `migration._FEATURE_TYPES` as `Any`, that is expected (the migration module is loaded by name, as `test_feat_03` in `tests/providers/dataforseo/test_serp_parse.py` does).

- [ ] **Step 2: Checks**

```bash
uv run ruff check spikes/s25_bing_checks.py && uv run ruff format spikes/s25_bing_checks.py && uv run ruff format --check spikes/s25_bing_checks.py && uv run mypy spikes/s25_bing_checks.py && uv run lint-imports && uv run pytest -n 0 --no-cov tests/spikes/test_s25.py -q
```

Expected: clean, PASS. Fix line length with `ruff format`, not by hand.

- [ ] **Step 3: Run it (offline)**

```bash
uv run python -m spikes.s25_bing_checks report --scratch "$S" > "$S/compare.md"; echo "exit $?"
wc -l "$S/compare.md"
```

Expected: `exit 0` and a markdown file of a few hundred lines. Read it whole before Task 7.

- [ ] **Step 4: Commit**

```bash
git add spikes/s25_bing_checks.py
git commit -m "S-25 Bing checks: offline comparison report of locations, languages and SERP answers"
```

### Task 7: The findings report, the READMEs and clean-up

**Files:**
- Create: `docs/superpowers/plans/2026-12-05-bing-phase-0-findings.md`
- Create: `backend/tests/fixtures/dataforseo/bing/README.md`
- Modify: `backend/tests/fixtures/dataforseo/README.md`

- [ ] **Step 1: Write `bing/README.md`**

Content, filled with the real values:

```markdown
# Bing fixtures (captured)

**Captured from the live DataForSEO API on 2026-12-05** by `backend/spikes/s25_bing_checks.py`
(Bing design phase 0, plan `docs/superpowers/plans/2026-12-05-bing-phase-0-checks.md`). These are
real answers, not synthetic ones. Nothing was removed from them: they held no login, password or
Basic auth value (the runner checks each answer before it writes it, and the files were checked
again after). DataForSEO answers carry no account data for these endpoints.

| File | Endpoint | Entries |
|---|---|---|
| `serp_locations.json` | `GET /v3/serp/bing/locations` (free) | <count> |
| `serp_languages.json` | `GET /v3/serp/bing/languages` (free) | <count> |
| `keywords_data_locations.json` | `GET /v3/keywords_data/bing/locations` (free) | <count> |
| `keywords_data_languages.json` | `GET /v3/keywords_data/bing/languages` (free) | <count or the status it answered> |
| `live_advanced_<name>.json` | `POST /v3/serp/bing/organic/live/advanced` | one search each, see `registry.json` |

The SERP answers come from the live method. Phase 2 reads `task_get/advanced` answers of the
standard queue; the design and DataForSEO say the result shape is the same, which phase 2 checks
on its first real standard answer.

`registry.json` records each SERP file's sha256 and `schema_hash`, as `../serp/registry.json`
does. No test reads it yet: phase 2 adds the parser path test for Bing.
```

Replace every `<...>` with the real number before committing. Write the list of files to match what was actually kept.

- [ ] **Step 2: Point the top README at it**

In `backend/tests/fixtures/dataforseo/README.md`, after the first paragraph (the one that starts with "**Synthetic.**"), add:

```markdown
The exception is `bing/`: answers captured from the live API for the Bing design's phase 0. Its
own README says what each file is.
```

- [ ] **Step 3: Write the findings report**

Create `docs/superpowers/plans/2026-12-05-bing-phase-0-findings.md` from `$S/compare.md`, the printed output of Tasks 2, 3 and 5, and the shape notes of Task 2 Step 4. Sections, in this order:

1. `# Bing phase 0: findings` and one line: date, what ran, what it cost (the `spent` line of Task 5).
2. `## What was read`: each endpoint, its status, its entry count; the dev database counts or "not read"; the line "Production was not read (AGENTS.md rule 6). To settle the codes in use there, the owner or the ops session runs the `used_locations` and `used_languages` queries of `STORED_SQL` in `backend/spikes/s25_bing_checks.py`, read-only."
3. `## Locations`: the counts of the comparison for each Bing list (same, differs, renumbered, Bing only, Google only, by type), the tables of "differs" and "renumbered", and the stored and sample locations with no Bing equivalent, by type, with City called out.
4. `## Location list shape`: whether `read_locations` read each Bing list with 0 skipped, and the field names of the first entry of each list against Google's (`location_code`, `location_name`, `location_code_parent`, `country_iso_code`, `location_type`).
5. `## Languages`: the Bing SERP and keyword data language lists, the project languages Bing lacks (web list and dev database), and Bing codes our `LanguageCode` (`^[a-z]{2}$`) would refuse.
6. `## Bing SERP answers`: the fixture table from the report, the types seen, the unmapped types, the `tasks[].data` key differences, and the Google parser paths missing from Bing answers.
7. `## Contradicts the design?`: one bullet per item below, each answered "No", "Yes: <what>" or "Inconclusive: <why>":
   - Design 4.4 and 5.1 item 5: every stored location and every sample location has a Bing entry with the same code and name. A "Yes" here means `core.provider_location_map` needs a Bing value (5.1 item 5); name how many and which types.
   - Design 4.4: city-level Bing SERP locations exist.
   - Design 4.4: codes "often match": give the share of Google codes present in Bing with the same name.
   - Design 4.3: Bing keyword data has its own location list, and its languages are English, French and German only.
   - Design 4.4: the Copilot answer (`ai_overview`) came back in the first live answer when Bing showed it. "Inconclusive" if no answer held one.
   - Design 4.1: the Copilot item has `markdown`, elements and references (compare with the Copilot fields column).
   - Design 4.1: the item types seen are within the 20 listed; name any outside it.
   - Design 5.1 item 2: types seen that have no code in `seo.serp_feature_types` (unmapped, and mapped codes not seeded). List them as the codes phase 2 must add beside `copilot_answer`.
   - Design 4.4: Bing took a body with only `keyword`, `location_code`, `language_code`, `device`, `os`, `depth`, and echoed them in `tasks[].data`.
   - Payload shape: Google parser paths missing from Bing answers, and `tasks[].data` keys that differ.
8. `## Notes for phase 2`: two bullets. First: "Add a test like `test_every_path_the_parser_reads_exists_in_the_fixtures` (`backend/tests/providers/dataforseo/test_serp_parse.py`) for the Bing parser's `READS_PATHS`, reading `tests/fixtures/dataforseo/bing/registry.json`, plus the schema hash and the every-fixture-parses tests. Add a `task_get/advanced` Bing fixture from the first standard run." Second: the location map decision this report supports.

Short plain sentences. No em dashes or en dashes:

```bash
grep -nP '[\x{2013}\x{2014}]' ../docs/superpowers/plans/2026-12-05-bing-phase-0-findings.md tests/fixtures/dataforseo/bing/README.md tests/fixtures/dataforseo/README.md
```

Expected: nothing printed.

- [ ] **Step 4: Final checks**

```bash
uv run ruff check spikes/s25_bing_checks.py tests/spikes/test_s25.py && uv run ruff format --check spikes/s25_bing_checks.py tests/spikes/test_s25.py && uv run mypy spikes/s25_bing_checks.py tests/spikes/test_s25.py && uv run lint-imports && uv run pytest -n 0 --no-cov tests/spikes/test_s25.py tests/providers/dataforseo/test_serp_parse.py -q
git status --short
```

Expected: all clean and PASS (the second test file proves the existing Google fixtures and registry are untouched). `git status` lists only the README and findings files.

- [ ] **Step 5: Commit**

```bash
cd .. && git add backend/tests/fixtures/dataforseo/bing/README.md backend/tests/fixtures/dataforseo/README.md docs/superpowers/plans/2026-12-05-bing-phase-0-findings.md
git commit -m "Bing phase 0: findings report and README for the captured Bing fixtures"
```

- [ ] **Step 6: Clean up**

```bash
rm -rf /private/tmp/claude-501/s/442517516736/scratchpad/bing-phase0
```

The full Google list and the dev database dump were scratch only. Report to the caller: the findings path, the spend, the "Contradicts the design?" answers, and the checks run (ruff, ruff format, mypy, lint-imports, the two test files serially).

## Left out on purpose

- No change under `backend/src/idraft`: no Bing endpoint, parser, location sync or migration. Those are phases 1 and 2.
- No parser path test for the Bing fixtures: phase 2 adds it with the Bing parser (Task 7 notes).
- No Bing keyword data search volume call (0.06 to 0.09 USD a task): phase 4 needs it, and the location list answers the phase 0 question for free.
- No production database read.
