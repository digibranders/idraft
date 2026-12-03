"""The counting rules of the site footprint (WP-78 task 5), ported from the design preview's
`fp-data.js`. One six-answer read, worked out by hand; every number below is counted from it."""

from __future__ import annotations

from datetime import date

import pytest

from idraft.domain.footprint import (
    SCOPES,
    Answer,
    Brand,
    HistoryRow,
    Source,
    co_domains,
    demand_bands,
    is_own_domain,
    last_seen_months,
    monthly,
    normalize_page,
    other_pages,
    own_pages,
    owner_of,
    section_of,
    sections,
    source_mix,
    summary,
)

READ_DAY = date(2026, 12, 2)
SITE = "acme.com"


def src(url: str, title: str = "t") -> Source:
    return Source(url=url, title=title)


# Six answers: four Google (a1 to a4) and two ChatGPT (a5, a6).
#   a1  50 volume, last seen Nov 20: acme /blog/seo/ (twice, once as a text fragment link),
#       acme /pricing and rival.com
#   a2  500, Nov 2: /blog/x/y/z (own, 3 folders) and a rival page
#   a3  5,000, Oct 30: /pricing, a third-party page and the same third-party host with www
#   a4  20,000, Aug 1: only third-party pages (cannot happen in a real read, but counts are exact)
#   a5  1,000 (ChatGPT), Nov 25: /pricing?utm_source=x and rival.com
#   a6  0 (ChatGPT), Nov 30: blog.acme.com/post (a subdomain: own)
ANSWERS = (
    Answer(
        "a1",
        "google",
        "q1",
        50,
        date(2026, 5, 1),
        date(2026, 11, 20),
        (
            src("https://www.acme.com/blog/seo/"),
            src("https://acme.com/blog/seo/#:~:text=hello"),
            src("https://acme.com/pricing"),
            src("https://rival.com/a"),
        ),
        None,
    ),
    Answer(
        "a2",
        "google",
        "q2",
        500,
        date(2026, 6, 1),
        date(2026, 11, 2),
        (
            src("https://acme.com/blog/x/y/z"),
            src("https://rival.com/b"),
        ),
        None,
    ),
    Answer(
        "a3",
        "google",
        "q3",
        5000,
        date(2026, 7, 1),
        date(2026, 10, 30),
        (
            src("https://acme.com/pricing"),
            src("https://other.org/p"),
            src("https://www.other.org/p"),
        ),
        None,
    ),
    Answer(
        "a4",
        "google",
        "q4",
        20000,
        date(2026, 8, 1),
        date(2026, 8, 1),
        (src("https://other.org/q"),),
        None,
    ),
    Answer(
        "a5",
        "chat_gpt",
        "q5",
        1000,
        date(2026, 9, 1),
        date(2026, 11, 25),
        (
            src("https://acme.com/pricing?utm_source=x&utm_medium=y"),
            src("https://rival.com/a"),
        ),
        ("fan one",),
    ),
    Answer(
        "a6",
        "chat_gpt",
        "q6",
        0,
        date(2026, 11, 30),
        date(2026, 11, 30),
        (src("https://blog.acme.com/post"),),
        None,
    ),
)
BRAND = Brand(domain=SITE, competitors=frozenset({"rival.com"}))


def test_page_addresses_merge_fragments_utm_parameters_and_www() -> None:
    assert (
        normalize_page("https://www.Acme.com/blog/seo/#:~:text=hello")
        == "https://acme.com/blog/seo/"
    )
    assert (
        normalize_page("https://acme.com/p?utm_source=x&a=1&utm_medium=y")
        == "https://acme.com/p?a=1"
    )
    assert normalize_page("https://acme.com/p?utm_source=x") == "https://acme.com/p"
    assert normalize_page("not a url") is None
    assert normalize_page("ftp://acme.com/x") is None


def test_own_domain_is_the_brand_or_a_subdomain_of_it() -> None:
    assert is_own_domain("acme.com", SITE)
    assert is_own_domain("blog.acme.com", SITE)
    assert not is_own_domain("notacme.com", SITE)
    assert not is_own_domain("acme.com.evil.org", SITE)


def test_owner_follows_the_brand() -> None:
    assert owner_of("www.rival.com", BRAND) == "competitor"
    assert owner_of("blog.acme.com", BRAND) == "own"
    assert owner_of("other.org", BRAND) == "third"
    # The same read for another brand: acme is now a competitor, rival the own site.
    other = Brand(domain="rival.com", competitors=frozenset({"acme.com"}))
    assert owner_of("acme.com", other) == "competitor"
    assert owner_of("rival.com", other) == "own"
    assert owner_of("blog.acme.com", other) == "third"


def test_own_pages_count_an_answer_once_per_page_and_merge_fragment_links() -> None:
    pages = own_pages(ANSWERS, BRAND, "google")
    by_path = {page.path: page for page in pages}
    # a1 cites /blog/seo/ twice (www and fragment): one page, one answer.
    assert by_path["/blog/seo/"].answers == 1
    assert by_path["/blog/seo/"].volume == 50
    # /pricing: a1 and a3.
    assert by_path["/pricing"].answers == 2
    assert by_path["/pricing"].volume == 5050
    assert (by_path["/pricing"].first_seen, by_path["/pricing"].last_seen) == (
        date(2026, 5, 1),
        date(2026, 11, 20),
    )
    assert by_path["/blog/x/y/z"].answers == 1
    assert [page.path for page in pages] == ["/pricing", "/blog/x/y/z", "/blog/seo/"]
    assert all(page.platforms == ("google",) for page in pages)


def test_other_pages_list_the_field_with_the_owner_and_platforms() -> None:
    pages = other_pages(ANSWERS, BRAND, "all")
    by_url = {page.url: page for page in pages}
    # other.org/p: cited by a3 under two hosts (www and not): one page, one answer.
    assert by_url["https://other.org/p"].answers == 1
    assert by_url["https://other.org/p"].owner == "third"
    assert by_url["https://rival.com/a"].answers == 2
    assert by_url["https://rival.com/a"].owner == "competitor"
    assert by_url["https://rival.com/a"].platforms == ("google", "chat_gpt")
    assert by_url["https://rival.com/a"].volume is None
    assert not any(page.owner == "own" for page in pages)


def test_co_domains_count_answers_once_per_domain() -> None:
    rows = {row.domain: row for row in co_domains(ANSWERS, BRAND, "google")}
    assert rows["other.org"].answers == 2  # a3 (under two hosts, once) and a4
    assert rows["rival.com"].answers == 2
    assert rows["rival.com"].owner == "competitor"
    assert rows["acme.com"].owner == "own"
    assert rows["acme.com"].answers == 3


def test_summary_of_google() -> None:
    s = summary(ANSWERS, BRAND, "google", read_day=READ_DAY)
    assert s.answers == 4
    assert s.volume == 25550
    assert s.pages == 3
    # Top two pages by answers: /pricing (a1, a3) and /blog/x/y/z (a2, volume 500 beats 50).
    assert s.top_share == pytest.approx(3 / 4)
    # Other domains: rival.com and other.org.
    assert s.other_domains == 2
    # Seen on or after Nov 2 (30 days before Dec 2): a1 (Nov 20) and a2 (Nov 2).
    assert s.recent == 2
    assert s.answers_by == {"google": 4, "chat_gpt": 2}
    assert s.volume_by == {"google": 25550, "chat_gpt": 1000}


def test_summary_of_all_adds_answers_and_never_volume() -> None:
    s = summary(ANSWERS, BRAND, "all", read_day=READ_DAY)
    assert s.answers == 6
    assert s.volume is None
    assert s.volume_by == {"google": 25550, "chat_gpt": 1000}
    # /pricing is in a1, a3 (google) and a5 (chat_gpt): an answer counts once per page.
    assert s.pages == 4
    assert own_pages(ANSWERS, BRAND, "all")[0].answers == 3


def test_an_empty_read_gives_nulls_and_not_zeros() -> None:
    s = summary((), BRAND, "all", read_day=READ_DAY)
    assert (s.answers, s.pages, s.other_domains, s.recent) == (0, 0, 0, 0)
    assert s.top_share is None
    assert s.volume is None
    assert source_mix((), BRAND, "all").shares is None
    assert last_seen_months((), "all") == ()
    assert sections((), BRAND, "all") == ()


def test_top_two_share_counts_distinct_answers() -> None:
    # a1 and a3 cite /pricing and a1 also cites /blog/seo/: the top two pages (/pricing 2,
    # then the tie /blog/seo/ and /blog/x/y/z at 1 answer, volume 500 first) touch a1, a2, a3.
    s = summary(ANSWERS[:3], BRAND, "google", read_day=READ_DAY)
    assert s.top_share == pytest.approx(3 / 3)
    assert s.answers == 3


def test_the_same_read_for_two_brands_classifies_owners_by_the_brand() -> None:
    mine = summary(ANSWERS, BRAND, "google", read_day=READ_DAY)
    rival = Brand(domain="rival.com", competitors=frozenset({"acme.com"}))
    theirs = summary(ANSWERS, rival, "google", read_day=READ_DAY)
    assert mine.pages == 3
    assert theirs.pages == 2  # rival.com/a (a1) and rival.com/b (a2)
    assert source_mix(ANSWERS, BRAND, "google").counts == (5, 2, 3)
    assert source_mix(ANSWERS, rival, "google").counts == (2, 5, 3)


def test_source_mix_counts_links_and_shares() -> None:
    mix = source_mix(ANSWERS, BRAND, "all")
    # own: a1 3, a2 1, a3 1, a5 1, a6 1 = 7; competitor: a1, a2, a5 = 3; third: a3 2, a4 1 = 3.
    assert mix.counts == (7, 3, 3)
    assert mix.total == 13
    assert mix.shares == pytest.approx((7 / 13, 3 / 13, 3 / 13))


@pytest.mark.parametrize(
    ("url", "section"),
    [
        ("https://acme.com/", "/"),
        ("https://acme.com", "/"),
        ("https://acme.com/blog", "/blog/"),
        ("https://acme.com/blog/post", "/blog/"),
        ("https://acme.com/blog/seo/post", "/blog/seo/"),
        ("https://www.acme.com/blog/seo/post/deep", "/blog/seo/"),
        ("https://blog.acme.com/post", "blog.acme.com"),
    ],
)
def test_section_of(url: str, section: str) -> None:
    assert section_of(url, SITE) == section


def test_sections_count_answers_once_and_pages_once() -> None:
    rows = {row.label: row for row in sections(ANSWERS, BRAND, "google")}
    assert (rows["/pricing/"].answers, rows["/pricing/"].pages) == (2, 1)
    # /blog/seo/ is two folders deep: it belongs to its first folder.
    assert (rows["/blog/"].answers, rows["/blog/"].pages) == (1, 1)
    assert (rows["/blog/x/"].answers, rows["/blog/x/"].pages) == (1, 1)
    assert (
        sum(row.pages for row in rows.values())
        == summary(ANSWERS, BRAND, "google", read_day=READ_DAY).pages
    )


def test_demand_bands_have_inclusive_lower_edges() -> None:
    edge = tuple(
        Answer(f"e{v}", "google", "q", v, None, None, (), None)
        for v in (99, 100, 999, 1000, 9999, 10000)
    )
    (row,) = demand_bands(edge, "google")
    assert row.platform == "google"
    assert row.counts == (1, 2, 2, 1)


def test_demand_bands_under_all_split_by_platform_and_add_back() -> None:
    rows = demand_bands(ANSWERS, "all")
    assert {r.platform: r.counts for r in rows} == {
        "google": (1, 1, 1, 1),
        "chat_gpt": (1, 0, 1, 0),
    }
    assert sum(sum(r.counts) for r in rows) == 6


def test_last_seen_months_fill_empty_months_with_zero() -> None:
    months = last_seen_months(ANSWERS, "google")
    keys = [m.key for m in months]
    assert keys == ["2026-08", "2026-09", "2026-10", "2026-11"]
    assert [dict(m.series)["google"] for m in months] == [1, 0, 1, 2]
    both = last_seen_months(ANSWERS, "all")
    assert sum(count for m in both for _, count in m.series) == 6


def test_monthly_under_all_has_no_volume() -> None:
    history = (
        HistoryRow("google", 2026, 11, 4, 300),
        HistoryRow("chat_gpt", 2026, 11, 1, 20),
        HistoryRow("google", 2026, 10, 2, 100),
    )
    assert [
        (p.year, p.month, p.platform, p.answers, p.volume) for p in monthly(history, "google")
    ] == [
        (2026, 10, "google", 2, 100),
        (2026, 11, "google", 4, 300),
    ]
    assert [(p.month, p.platform, p.volume) for p in monthly(history, "all")] == [
        (10, "google", None),
        (11, "google", None),
        (11, "chat_gpt", None),
    ]


def test_scopes_are_all_and_the_two_platforms() -> None:
    assert SCOPES == ("all", "google", "chat_gpt")
