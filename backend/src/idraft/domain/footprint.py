"""The counting rules of the site footprint (WP-78), as pure functions over the stored answers.

Every number the page shows is counted here from the answers of one read, so a count and the rows
behind it always agree. The rules are those of the design preview (`fp-data.js`):

- A page is its normalised address: host in lower case without `www.`, no fragment (such as
  `#:~:text=`), no `utm_*` parameter.
- An answer counts once for each page it cites, and once in the answer total.
- Owner of a cited domain: own (the brand's domain or a subdomain of it), competitor (a tracked
  domain other than the brand), or third.
- Under the scope `all` answers and pages add up (an answer counts once per platform it is in);
  modeled demand is never added across platforms (two algorithms), so it is None.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Final, Literal
from urllib.parse import parse_qsl, urlencode, urlsplit

Platform = Literal["google", "chat_gpt"]
Scope = Literal["all", "google", "chat_gpt"]
Owner = Literal["own", "competitor", "third"]
PLATFORMS: Final[tuple[Platform, ...]] = ("google", "chat_gpt")
SCOPES: Final[tuple[Scope, ...]] = ("all", "google", "chat_gpt")
# Edges of the demand bands: under 100, 100 to 999, 1,000 to 9,999, 10,000 or more.
DEMAND_EDGES: Final = (100, 1000, 10000)
RECENT_DAYS: Final = 30
TOP_PAGES: Final = 2


@dataclass(frozen=True, slots=True)
class Source:
    url: str
    title: str


@dataclass(frozen=True, slots=True)
class Answer:
    id: str
    platform: Platform
    question: str
    ai_search_volume: int
    first_seen: date | None
    last_seen: date | None
    sources: tuple[Source, ...]
    fan_out: tuple[str, ...] | None


@dataclass(frozen=True, slots=True)
class Brand:
    """The site in view and the domains the project tracks as competitors."""

    domain: str
    competitors: frozenset[str]


@dataclass(frozen=True, slots=True)
class HistoryRow:
    platform: Platform
    year: int
    month: int
    answers: int
    volume: int


@dataclass(frozen=True, slots=True)
class PageRow:
    url: str
    path: str
    title: str
    domain: str
    owner: Owner
    answers: int
    volume: int | None
    first_seen: date | None
    last_seen: date | None
    answer_ids: tuple[str, ...]
    platforms: tuple[Platform, ...]


@dataclass(frozen=True, slots=True)
class DomainRow:
    domain: str
    owner: Owner
    answers: int
    volume: int | None


@dataclass(frozen=True, slots=True)
class Summary:
    answers: int
    volume: int | None
    volume_by: dict[Platform, int]
    answers_by: dict[Platform, int]
    pages: int
    top_share: float | None
    top_pages: tuple[PageRow, ...]
    other_domains: int
    recent: int


@dataclass(frozen=True, slots=True)
class MonthPoint:
    year: int
    month: int
    platform: Platform
    answers: int
    volume: int | None


@dataclass(frozen=True, slots=True)
class SourceMix:
    # Links to your pages, to a tracked competitor's, and to anyone else's.
    counts: tuple[int, int, int]
    total: int
    shares: tuple[float, float, float] | None


@dataclass(frozen=True, slots=True)
class SectionRow:
    label: str
    answers: int
    pages: int


@dataclass(frozen=True, slots=True)
class DemandBandRow:
    platform: Platform
    counts: tuple[int, int, int, int]


@dataclass(frozen=True, slots=True)
class LastSeenMonth:
    key: str
    series: tuple[tuple[Platform, int], ...]


def platforms_of(scope: Scope) -> tuple[Platform, ...]:
    return PLATFORMS if scope == "all" else (scope,)


def answers_in(answers: Iterable[Answer], scope: Scope) -> list[Answer]:
    return [a for a in answers if scope == "all" or a.platform == scope]


def _host(url: str) -> str | None:
    """The host of an http(s) address in lower case without `www.`, or None."""
    try:
        parts = urlsplit(url.strip())
        host = parts.hostname
    except ValueError:
        return None
    if parts.scheme not in ("http", "https") or not host:
        return None
    return host.removeprefix("www.")


def normalize_page(url: str) -> str | None:
    """The address a page is counted under, or None for something that is not a web page."""
    host = _host(url)
    if host is None:
        return None
    parts = urlsplit(url.strip())
    query = [
        (k, v)
        for k, v in parse_qsl(parts.query, keep_blank_values=True)
        if not k.startswith("utm_")
    ]
    path = parts.path
    return f"{parts.scheme}://{host}{path}" + (f"?{urlencode(query)}" if query else "")


def path_of(url: str) -> str:
    parts = urlsplit(url)
    return (parts.path or "/") + (f"?{parts.query}" if parts.query else "")


def is_own_domain(domain: str, site: str) -> bool:
    return domain == site or domain.endswith(f".{site}")


def owner_of(domain: str, brand: Brand) -> Owner:
    bare = domain.removeprefix("www.")
    if is_own_domain(bare, brand.domain):
        return "own"
    return "competitor" if bare in brand.competitors else "third"


@dataclass(frozen=True, slots=True)
class _Cited:
    url: str
    title: str
    domain: str
    owner: Owner


def _cited(answer: Answer, brand: Brand) -> list[_Cited]:
    out: list[_Cited] = []
    for source in answer.sources:
        url = normalize_page(source.url)
        host = _host(source.url)
        if url is not None and host is not None:
            out.append(_Cited(url, source.title, host, owner_of(host, brand)))
    return out


def _volume(rows: Iterable[Answer], scope: Scope) -> int | None:
    return None if scope == "all" else sum(a.ai_search_volume for a in rows)


@dataclass(slots=True)
class _Page:
    cited: _Cited
    answers: list[Answer]


def _pages(answers: Sequence[Answer], brand: Brand, scope: Scope, *, own: bool) -> list[PageRow]:
    pages: dict[str, _Page] = {}
    for answer in answers_in(answers, scope):
        seen: set[str] = set()
        for cited in _cited(answer, brand):
            if (cited.owner == "own") != own or cited.url in seen:
                continue
            seen.add(cited.url)
            pages.setdefault(cited.url, _Page(cited, [])).answers.append(answer)
    rows = []
    for url, page in pages.items():
        members = page.answers
        firsts = [a.first_seen for a in members if a.first_seen]
        lasts = [a.last_seen for a in members if a.last_seen]
        rows.append(
            PageRow(
                url=url,
                path=path_of(url),
                title=page.cited.title,
                domain=page.cited.domain,
                owner=page.cited.owner,
                answers=len(members),
                volume=_volume(members, scope),
                first_seen=min(firsts) if firsts else None,
                last_seen=max(lasts) if lasts else None,
                answer_ids=tuple(a.id for a in members),
                # In the order the platforms first appear among the answers.
                platforms=tuple(dict.fromkeys(a.platform for a in members)),
            )
        )
    return sorted(rows, key=lambda r: (-r.answers, -(r.volume or 0), r.path if own else r.url))


def own_pages(answers: Sequence[Answer], brand: Brand, scope: Scope) -> list[PageRow]:
    """Pages of the brand's site that the answers cite, most answers first."""
    return _pages(answers, brand, scope, own=True)


def other_pages(answers: Sequence[Answer], brand: Brand, scope: Scope) -> list[PageRow]:
    """Pages of other sites cited in the same answers: the field a page of yours competes in."""
    return _pages(answers, brand, scope, own=False)


def co_domains(answers: Sequence[Answer], brand: Brand, scope: Scope) -> list[DomainRow]:
    """Domains cited in the answers that cite the brand, by how many of those answers each is in."""
    seen_in: dict[str, tuple[Owner, list[Answer]]] = {}
    for answer in answers_in(answers, scope):
        for domain in {c.domain: c.owner for c in _cited(answer, brand)}.items():
            seen_in.setdefault(domain[0], (domain[1], []))[1].append(answer)
    rows = [
        DomainRow(domain, owner, len(members), _volume(members, scope))
        for domain, (owner, members) in seen_in.items()
    ]
    return sorted(rows, key=lambda r: (-r.answers, -(r.volume or 0), r.domain))


def summary(answers: Sequence[Answer], brand: Brand, scope: Scope, *, read_day: date) -> Summary:
    chosen = answers_in(answers, scope)
    pages = own_pages(answers, brand, scope)
    top = pages[:TOP_PAGES]
    touched = {answer_id for page in top for answer_id in page.answer_ids}
    since = read_day - timedelta(days=RECENT_DAYS)
    return Summary(
        answers=len(chosen),
        volume=_volume(chosen, scope),
        volume_by={
            p: sum(a.ai_search_volume for a in answers if a.platform == p) for p in PLATFORMS
        },
        answers_by={p: sum(1 for a in answers if a.platform == p) for p in PLATFORMS},
        pages=len(pages),
        top_share=len(touched) / len(chosen) if chosen else None,
        top_pages=tuple(top),
        other_domains=sum(1 for d in co_domains(answers, brand, scope) if d.owner != "own"),
        recent=sum(1 for a in chosen if a.last_seen is not None and a.last_seen >= since),
    )


def monthly(history: Iterable[HistoryRow], scope: Scope) -> list[MonthPoint]:
    """Stored monthly answers, oldest first. Under `all` there is no volume."""
    order = {p: i for i, p in enumerate(PLATFORMS)}
    rows = sorted(
        (h for h in history if scope == "all" or h.platform == scope),
        key=lambda h: (h.year, h.month, order[h.platform]),
    )
    return [
        MonthPoint(h.year, h.month, h.platform, h.answers, None if scope == "all" else h.volume)
        for h in rows
    ]


def source_mix(answers: Sequence[Answer], brand: Brand, scope: Scope) -> SourceMix:
    counts = {"own": 0, "competitor": 0, "third": 0}
    for answer in answers_in(answers, scope):
        for cited in _cited(answer, brand):
            counts[cited.owner] += 1
    total = sum(counts.values())
    triple = (counts["own"], counts["competitor"], counts["third"])
    shares = None if total == 0 else (triple[0] / total, triple[1] / total, triple[2] / total)
    return SourceMix(counts=triple, total=total, shares=shares)


def section_of(url: str, site: str) -> str:
    """The part of the site a page belongs to: a page more than two folders deep belongs to its
    first two folders, a shallower one to its first, the root to `/`, a subdomain to its host."""
    host = _host(url)
    if host is None:
        return ""
    if host != site:
        return host
    folders = [f for f in urlsplit(url).path.split("/") if f]
    if not folders:
        return "/"
    return "/" + "/".join(folders[: 2 if len(folders) > 2 else 1]) + "/"


def sections(answers: Sequence[Answer], brand: Brand, scope: Scope) -> tuple[SectionRow, ...]:
    parts: dict[str, tuple[set[str], set[str]]] = defaultdict(lambda: (set(), set()))
    for answer in answers_in(answers, scope):
        for cited in _cited(answer, brand):
            if cited.owner != "own":
                continue
            ids, urls = parts[section_of(cited.url, brand.domain)]
            ids.add(answer.id)
            urls.add(cited.url)
    rows = [SectionRow(label, len(ids), len(urls)) for label, (ids, urls) in parts.items()]
    return tuple(sorted(rows, key=lambda r: (-r.answers, r.label)))


def demand_bands(answers: Sequence[Answer], scope: Scope) -> tuple[DemandBandRow, ...]:
    """Answers per band of modeled demand, for each platform the scope draws."""
    out = []
    for platform in platforms_of(scope):
        counts = [0, 0, 0, 0]
        for answer in answers_in(answers, platform):
            counts[sum(1 for edge in DEMAND_EDGES if answer.ai_search_volume >= edge)] += 1
        out.append(DemandBandRow(platform, (counts[0], counts[1], counts[2], counts[3])))
    return tuple(out)


def last_seen_months(answers: Sequence[Answer], scope: Scope) -> tuple[LastSeenMonth, ...]:
    """Answers by the month the sample last recorded them, from the first month with one to the
    last. A month with none counts 0."""
    chosen = [a for a in answers_in(answers, scope) if a.last_seen is not None]
    if not chosen:
        return ()
    months = sorted({(a.last_seen.year, a.last_seen.month) for a in chosen if a.last_seen})
    (year, month), last = months[0], months[-1]
    out = []
    while (year, month) <= last:
        series = tuple(
            (
                p,
                sum(
                    1
                    for a in chosen
                    if a.platform == p
                    and a.last_seen
                    and (a.last_seen.year, a.last_seen.month) == (year, month)
                ),
            )
            for p in platforms_of(scope)
        )
        out.append(LastSeenMonth(f"{year}-{month:02d}", series))
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return tuple(out)
