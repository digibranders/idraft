"""S-25: the Bing checks before any Bing row exists (docs/superpowers/specs/
2026-12-05-bing-search-design.md, phase 0).

Fetches DataForSEO's free Bing location and language lists, compares them with the Google list
and the locations the development database holds, and keeps a few live Bing SERP answers as
fixtures. Answers are written only when they hold no credential. From `backend/`, with
ENV the main checkout's `backend/.env` (and `backend/.env.migrator` for `stored`):

    uv run --env-file ENV python -m spikes.s25_bing_checks lists --scratch DIR
    uv run --env-file ENV python -m spikes.s25_bing_checks stored --scratch DIR
    uv run --env-file ENV python -m spikes.s25_bing_checks serps --cap 0.10
    uv run --env-file ENV python -m spikes.s25_bing_checks recapture --cap 0.10
    uv run python -m spikes.s25_bing_checks report --scratch DIR
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import hashlib
import importlib
import json
import math
import os
import re
import time
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any, Final

from idraft.providers.contract import ProviderCallError
from idraft.providers.dataforseo.locations import (
    LOCATIONS_PATH,
    LocationListError,
    ProviderLocation,
    read_locations,
)
from idraft.providers.dataforseo.schema_hash import reads, schema_hash, schema_paths
from idraft.providers.dataforseo.serp import LIVE_FAMILY
from idraft.providers.dataforseo.serp_parse import FEATURE_TYPES, READS_PATHS
from spikes.common import Budget, first_result, live, run, say, task_cost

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
# A list larger than this goes to the scratch folder, not the fixtures. No test reads the lists,
# and they are free to fetch again with `lists`.
MAX_FIXTURE_BYTES: Final = 500_000
PAGE_PRICE: Final = Decimal("0.002")  # live, per 10 results (design section 4.1)
STANDARD_PAGE_PRICE: Final = Decimal("0.0006")  # standard queue, per 10 results
POST_PATH: Final = "/v3/serp/bing/organic/task_post"
READY_PATH: Final = "/v3/serp/bing/organic/tasks_ready"
GET_PATH: Final = "/v3/serp/bing/organic/task_get/advanced"
POLL_SECONDS: Final = 20
WAIT_SECONDS: Final = 600
# `LANGUAGE_CODES` of apps/web/src/lib/format/language.ts: what the forms offer.
PROJECT_LANGUAGES: Final = (
    "en",
    "de",
    "fr",
    "es",
    "it",
    "nl",
    "pt",
    "sv",
    "da",
    "no",
    "fi",
    "pl",
    "cs",
    "tr",
    "ru",
    "ar",
    "hi",
    "ja",
    "ko",
    "zh",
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
    queue: str = "live"  # "standard": task_post, then task_get/advanced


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


def _std(name: str, keyword: str, location: int, language: str) -> Call:
    return Call(name, keyword, location, language, *_DESKTOP, queue="standard")


RECAPTURE: Final = (
    _std("std_us_zero_trust", "what is zero trust security", 2840, "en"),
    _std("std_us_crm", "best crm software", 2840, "en"),
    _std("std_us_iphone", "iphone 15 price", 2840, "en"),
    _std("std_nyc_dentist", "dentist", 1023191, "en"),
    _std("std_de_zero_trust", "was ist zero trust", 2276, "de"),
    _std("std_ae_dubai", "cyber security company dubai", 2784, "en"),
    Call("live_us_crm", "best crm software", 2840, "en", *_DESKTOP),
    Call("live_us_iphone", "iphone 15 price", 2840, "en", *_DESKTOP),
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


def price(depth: int, *, standard: bool = False) -> Decimal:
    return (STANDARD_PAGE_PRICE if standard else PAGE_PRICE) * math.ceil(depth / 10)


def recapture_total(calls: Iterable[Call]) -> Decimal:
    return sum((price(c.depth, standard=c.queue == "standard") for c in calls), Decimal(0))


def post_body(call: Call, location_code: int) -> dict[str, object]:
    """A standard-queue Bing task: the live fields, the standard priority and a tag."""
    return {**body_of(call, location_code), "priority": 1, "tag": f"s25-{call.name}"}


def ready_ids(content: bytes) -> set[str]:
    """The task ids a `tasks_ready` answer lists (every finished task of the account)."""
    task = (json.loads(content).get("tasks") or [{}])[0]
    entries = (e for e in task.get("result") or [] if isinstance(e, dict))
    return {str(e["id"]) for e in entries if e.get("id")}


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


async def _stored(scratch: Path) -> None:
    raise SystemExit(f"stored ({scratch}): added in Task 3")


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


def _answered(call: Call, answer: Mapping[str, Any], cost: Decimal | None) -> str:
    """The line one capture prints: status, item types, Copilot, se_results_count, cost."""
    task = (answer.get("tasks") or [{}])[0]
    status = f"status {task.get('status_code')} {task.get('status_message')!r}"
    if task.get("status_code") != _OK:
        return f"{call.name}: {status}; cost {cost}; a finding, not saved"
    summary = summarize_serp(answer)
    count = first_result(answer).get("se_results_count")
    return (
        f"{call.name}: {status}; types {', '.join(summary.item_types)}; "
        f"Copilot: {summary.copilot}; se_results_count {count}; cost {cost}"
    )


async def _recapture(cap: Decimal) -> None:
    budget = Budget(cap=cap)
    budget.allow(recapture_total(RECAPTURE))
    secrets = _secrets()
    standard = [call for call in RECAPTURE if call.queue == "standard"]
    entries: list[dict[str, object]] = []
    paid: dict[str, Decimal | None] = {}

    def save(call: Call, prefix: str, content: bytes, answer: Mapping[str, Any]) -> None:
        say(_answered(call, answer, paid[call.name]))
        task = (answer.get("tasks") or [{}])[0]
        if answer.get("status_code") != _OK or task.get("status_code") != _OK:
            return
        name = f"{prefix}_{call.name}"
        text = keep(FIXTURES / f"{name}.json", content, secrets)
        entries.append(registry_entry(name, text, summarize_serp(answer), datetime.now(UTC).date()))

    try:
        async with live() as api:
            ids: dict[str, Call] = {}
            try:
                posted = await api.client.call(
                    "POST",
                    POST_PATH,
                    sending=True,
                    body=[post_body(call, int(call.location)) for call in standard],
                )
            except ProviderCallError as error:
                budget.charge(None, fallback=recapture_total(standard))  # it may have been paid for
                say(f"task_post failed: {error.error.kind.value}; no standard task is known")
            else:
                for call, task in zip(standard, json.loads(posted.content)["tasks"], strict=True):
                    paid[call.name] = Decimal(str(task["cost"])) if "cost" in task else None
                    budget.charge(paid[call.name], fallback=price(call.depth, standard=True))
                    if task.get("id") and task.get("status_code") == 20100:
                        ids[str(task["id"])] = call
                    else:
                        say(
                            f"{call.name}: not created, status {task.get('status_code')} "
                            f"{task.get('status_message')!r}"
                        )
            deadline = time.monotonic() + WAIT_SECONDS
            waiting = dict(ids)
            while waiting and time.monotonic() < deadline:
                try:
                    listed = await api.client.call("GET", READY_PATH, family="tasks_ready")
                except ProviderCallError as error:
                    say(f"tasks_ready failed: {error.error.kind.value}")
                else:
                    for task_id in ready_ids(listed.content) & waiting.keys():
                        call = waiting.pop(task_id)
                        try:
                            got = await api.client.call("GET", f"{GET_PATH}/{task_id}")
                        except ProviderCallError as error:
                            say(f"{call.name}: task_get failed: {error.error.kind.value}")
                            continue
                        save(call, "task_get_advanced", got.content, json.loads(got.content))
                if waiting:
                    say(f"{len(waiting)} standard tasks not ready yet")
                    await asyncio.sleep(POLL_SECONDS)
            for call in waiting.values():
                say(f"{call.name}: never arrived within {WAIT_SECONDS} seconds")
            for call in (c for c in RECAPTURE if c.queue == "live"):
                body = [body_of(call, int(call.location))]
                try:
                    answered = await api.client.call(
                        "POST", LIVE_PATH, family=LIVE_FAMILY, sending=True, body=body
                    )
                except ProviderCallError as error:
                    budget.charge(None, fallback=price(call.depth))  # it may have been paid for
                    say(f"{call.name}: the call failed: {error.error.kind.value}")
                    continue
                answer = json.loads(answered.content)
                paid[call.name] = task_cost(answer)
                budget.charge(paid[call.name], fallback=price(call.depth))
                save(call, "live_advanced", answered.content, answer)
    finally:
        registry = {
            "endpoint": "serp/bing/organic standard task_get/advanced and live",
            "fixtures": entries,
        }
        (FIXTURES / "registry_recapture.json").write_text(json.dumps(registry, indent=2) + "\n")
    say(f"spent ${budget.spent} of a ${budget.cap} cap")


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
    path = scratch / f"{name}.json"  # the location lists are never committed: too large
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


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m spikes.s25_bing_checks")
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("lists", "stored", "report"):
        commands.add_parser(name).add_argument("--scratch", type=Path, required=True)
    commands.add_parser("recapture").add_argument("--cap", type=Decimal, required=True)
    serps = commands.add_parser("serps")
    serps.add_argument("--cap", type=Decimal, required=True)
    serps.add_argument("--scratch", type=Path, required=True)
    arguments = parser.parse_args()
    if arguments.command == "lists":
        run(lambda: _lists(arguments.scratch))
    elif arguments.command == "stored":
        run(lambda: _stored(arguments.scratch))
    elif arguments.command == "recapture":
        run(lambda: _recapture(arguments.cap))
    elif arguments.command == "serps":
        run(lambda: _serps(arguments.cap, arguments.scratch))
    else:
        _report(arguments.scratch)


if __name__ == "__main__":
    main()
