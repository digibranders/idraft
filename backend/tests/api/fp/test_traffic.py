"""`GET {P}/fp/traffic` (GA4 all traffic, spec 2026-12-01 section 6.3; doc 19 section 3.10):
visits, engaged visits, key events and revenue of every channel of the project's GA4 property."""

from __future__ import annotations

import json
import uuid
from datetime import date
from decimal import Decimal
from typing import Any

import httpx
import pytest

from idraft.api.resources import Resources
from tests.api.auth.support import Workspace, execute, fetchrow, make_workspace
from tests.api.entities.support import Caller, member, problem
from tests.api.internal_links.support import url_id
from tests.api.keywords.support import project_url
from tests.api.workspaces.support import make_project
from tests.conftest import PostgresServer

FROM, TO = "2026-11-01", "2026-11-10"
# The ten days just before FROM and TO.
PREVIOUS_FROM, PREVIOUS_TO = "2026-10-22", "2026-10-31"
SINCE = "2026-08-01"


async def _integration(
    pg: PostgresServer,
    workspace: Workspace,
    project_id: uuid.UUID,
    *,
    through: str | None = TO,
    traffic_since: str | None = SINCE,
    landing_through: str | None = TO,
    kind: str = "ga4",
    time_zone: str | None = "Europe/Berlin",
) -> uuid.UUID:
    state: dict[str, Any] = {}
    if through is not None:
        state = {
            "ga4": {
                "version": 2,
                "through": through,
                "since": SINCE,
                "complete": True,
                "failures": 0,
                "retry_at": None,
                "traffic_since": traffic_since,
                "landing_through": landing_through,
                "time_zone": time_zone,
            }
        }
    connection = await fetchrow(
        pg,
        "INSERT INTO fp.connections (workspace_id, product, auth_method, subject_id, scopes, "
        "status) VALUES ($1, 'google', 'oauth', $2, '{openid}', 'revoked') RETURNING id",
        workspace.id,
        uuid.uuid4().hex,
    )
    row = await fetchrow(
        pg,
        "INSERT INTO fp.integrations (workspace_id, project_id, kind, external_property, "
        "connection_id, scopes, status, last_success_at, backfill_state) VALUES ($1, $2, $3, "
        "$4, $5, '{openid}', 'active', now(), $6::jsonb) RETURNING id",
        workspace.id,
        project_id,
        kind,
        f"properties/{uuid.uuid4().int % 10**9}",
        connection["id"],
        json.dumps(state),
    )
    integration_id: uuid.UUID = row["id"]
    return integration_id


async def _row(
    pg: PostgresServer,
    workspace: Workspace,
    project_id: uuid.UUID,
    integration_id: uuid.UUID,
    day: str,
    channel: str,
    sessions: int,
    *,
    source: str = "google",
    medium: str = "organic",
    engaged: int | None = None,
    key_events: str = "0",
    revenue: str = "0",
    landing: int = 0,
    state: str = "final",
) -> None:
    await execute(
        pg,
        "INSERT INTO fp.ga4_traffic_daily (integration_id, metric_date, channel_group, source, "
        "medium, landing_url_id, workspace_id, project_id, sessions, engaged_sessions, "
        "key_events, revenue, data_state) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, "
        "$12, $13)",
        integration_id,
        date.fromisoformat(day),
        channel,
        source,
        medium,
        landing,
        workspace.id,
        project_id,
        sessions,
        sessions if engaged is None else engaged,
        Decimal(key_events),
        Decimal(revenue),
        state,
    )


async def _world(
    resources: Resources, migrated: PostgresServer
) -> tuple[Workspace, uuid.UUID, Caller]:
    workspace = await make_workspace(migrated)
    owner = await member(resources, migrated, workspace, "owner")
    return workspace, await make_project(migrated, workspace.id), owner


async def _get(
    api: httpx.AsyncClient,
    workspace: Workspace,
    project_id: uuid.UUID,
    caller: Caller,
    **params: str,
) -> httpx.Response:
    return await api.get(
        project_url(workspace, project_id, "fp", "traffic"),
        params=params,
        headers=caller.headers,
    )


async def _ok(
    api: httpx.AsyncClient,
    workspace: Workspace,
    project_id: uuid.UUID,
    caller: Caller,
    **params: str,
) -> dict[str, Any]:
    response = await _get(api, workspace, project_id, caller, **params)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


async def test_no_integration_is_connected_false_and_empty(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _world(resources, migrated)

    body = await _ok(api, workspace, project, owner, **{"from": FROM, "to": TO})

    assert body["data"] == {"totals": None, "series": [], "rows": []}
    assert body["meta"] == {
        "connected": False,
        "last_success_at": None,
        "data_through": None,
        "traffic_since": None,
        "landing_pages_through": None,
        "partial_date": None,
        "window": {"from": FROM, "to": TO, "timezone": "UTC"},
        "totals_window": None,
        "compare_window": None,
        "window_collected": False,
        "groups_total": 0,
        "time_zone": None,
        "notes": [],
    }


async def test_a_gsc_property_does_not_connect(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _world(resources, migrated)
    await _integration(migrated, workspace, project, kind="gsc")

    body = await _ok(api, workspace, project, owner, **{"from": FROM, "to": TO})

    assert body["meta"]["connected"] is False


async def test_a_property_whose_traffic_was_never_stored_says_so_and_reads_nothing(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _world(resources, migrated)
    # A state of version 1: the AI numbers are collected, the traffic is not begun.
    integration = await _integration(migrated, workspace, project, traffic_since=None)
    await _row(migrated, workspace, project, integration, FROM, "Direct", 9)

    body = await _ok(api, workspace, project, owner, **{"from": FROM, "to": TO})

    assert body["data"] == {"totals": None, "series": [], "rows": []}
    assert body["meta"]["connected"] is True
    assert body["meta"]["window_collected"] is False
    assert body["meta"]["notes"] == [
        "Google Analytics traffic has not been collected yet for this project."
    ]


async def test_totals_are_final_days_with_the_previous_period_of_equal_length(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _world(resources, migrated)
    integration = await _integration(migrated, workspace, project)
    await _row(
        migrated, workspace, project, integration, "2026-11-01", "Direct", 10,
        engaged=6, key_events="1.50", revenue="20.00", source="(direct)", medium="(none)",
    )  # fmt: skip
    await _row(
        migrated, workspace, project, integration, "2026-11-02", "Organic Search", 30,
        engaged=20, key_events="2", revenue="-5.25",
    )  # fmt: skip
    # A page row is never added to the totals, and the partial day stays out of them
    await _row(
        migrated, workspace, project, integration, "2026-11-02", "Organic Search", 99, landing=7
    )
    await _row(migrated, workspace, project, integration, TO, "Direct", 500, state="partial")
    await _row(migrated, workspace, project, integration, PREVIOUS_FROM, "Direct", 20, engaged=10)

    body = await _ok(api, workspace, project, owner, **{"from": FROM, "to": TO})

    assert body["data"]["totals"] == {
        "sessions": 40,
        "engaged_sessions": 26,
        "key_events": "3.50",
        "revenue": "14.75",
        "previous": {
            "sessions": 20,
            "engaged_sessions": 10,
            "key_events": "0.00",
            "revenue": "0.00",
        },
    }
    meta = body["meta"]
    assert meta["totals_window"] == {"from": FROM, "to": "2026-11-10", "timezone": "UTC"}
    assert meta["compare_window"] == {"from": PREVIOUS_FROM, "to": PREVIOUS_TO, "timezone": "UTC"}
    assert (meta["window_collected"], meta["traffic_since"], meta["data_through"]) == (
        True,
        SINCE,
        TO,
    )
    assert meta["partial_date"] == TO
    assert meta["time_zone"] == "Europe/Berlin"


@pytest.mark.usefixtures("calendar_months")
async def test_last_month_compares_with_the_whole_month_before_this_month_with_the_same_days(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _world(resources, migrated)
    await _integration(migrated, workspace, project)

    october = await _ok(
        api, workspace, project, owner, **{"from": "2026-10-01", "to": "2026-10-31"}
    )
    to_date = await _ok(api, workspace, project, owner, **{"from": FROM, "to": TO})

    assert october["meta"]["compare_window"] == {
        "from": "2026-09-01",
        "to": "2026-09-30",
        "timezone": "UTC",
    }
    assert to_date["meta"]["compare_window"] == {
        "from": "2026-10-01",
        "to": "2026-10-10",
        "timezone": "UTC",
    }


async def test_a_window_past_the_last_final_day_is_summed_to_it_and_compared_equally(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _world(resources, migrated)
    integration = await _integration(migrated, workspace, project, through="2026-11-08")
    await _row(migrated, workspace, project, integration, "2026-11-08", "Direct", 5)
    # the five days just before 2026-11-04 to 2026-11-08
    await _row(migrated, workspace, project, integration, "2026-10-30", "Direct", 3)

    body = await _ok(api, workspace, project, owner, **{"from": "2026-11-04", "to": TO})

    meta = body["meta"]
    assert meta["totals_window"] == {"from": "2026-11-04", "to": "2026-11-08", "timezone": "UTC"}
    assert meta["compare_window"] == {"from": "2026-10-30", "to": "2026-11-03", "timezone": "UTC"}
    assert body["data"]["totals"]["sessions"] == 5
    assert body["data"]["totals"]["previous"]["sessions"] == 3


async def test_a_compared_period_before_the_first_stored_day_gives_no_previous(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _world(resources, migrated)
    integration = await _integration(migrated, workspace, project, traffic_since="2026-11-01")
    await _row(migrated, workspace, project, integration, FROM, "Direct", 10)

    body = await _ok(api, workspace, project, owner, **{"from": FROM, "to": TO})

    assert body["data"]["totals"]["sessions"] == 10
    assert body["data"]["totals"]["previous"] is None
    assert (
        "The compared period is not fully collected, so no comparison is shown."
        in body["meta"]["notes"]
    )


async def test_the_series_has_every_channel_every_day_and_marks_the_partial_day(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _world(resources, migrated)
    integration = await _integration(migrated, workspace, project)
    await _row(migrated, workspace, project, integration, "2026-11-09", "Direct", 4)
    await _row(migrated, workspace, project, integration, "2026-11-09", "Organic Search", 6)
    await _row(migrated, workspace, project, integration, TO, "Direct", 2, state="partial")
    await _row(
        migrated, workspace, project, integration, TO, "Direct", 50, landing=3, state="partial"
    )

    body = await _ok(api, workspace, project, owner, **{"from": FROM, "to": TO})

    assert body["data"]["series"] == [
        {"day": "2026-11-09", "channel_group": "Direct", "sessions": 4, "partial": False},
        {"day": "2026-11-09", "channel_group": "Organic Search", "sessions": 6, "partial": False},
        {"day": TO, "channel_group": "Direct", "sessions": 2, "partial": True},
    ]
    assert body["meta"]["partial_date"] == TO


async def test_channels_sources_and_pages_are_grouped_largest_first_with_the_previous_period(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _world(resources, migrated)
    integration = await _integration(migrated, workspace, project)
    page = await url_id(migrated, "https://example.com/pricing")
    await _row(migrated, workspace, project, integration, "2026-11-01", "Organic Search", 30)
    await _row(
        migrated, workspace, project, integration, "2026-11-02", "Organic Search", 5, source="bing"
    )
    await _row(
        migrated,
        workspace,
        project,
        integration,
        "2026-11-02",
        "Direct",
        40,
        source="(direct)",
        medium="(none)",
    )
    await _row(
        migrated,
        workspace,
        project,
        integration,
        PREVIOUS_FROM,
        "Direct",
        10,
        source="(direct)",
        medium="(none)",
    )
    await _row(
        migrated,
        workspace,
        project,
        integration,
        "2026-11-03",
        "Direct",
        8,
        source="",
        medium="",
        landing=page,
    )
    await _row(
        migrated,
        workspace,
        project,
        integration,
        "2026-11-04",
        "Organic Search",
        2,
        source="",
        medium="",
        landing=page,
    )

    channels = await _ok(api, workspace, project, owner, **{"from": FROM, "to": TO})
    sources = await _ok(
        api, workspace, project, owner, **{"from": FROM, "to": TO, "group_by": "source"}
    )
    pages = await _ok(
        api, workspace, project, owner, **{"from": FROM, "to": TO, "group_by": "landing_page"}
    )

    assert [(r["key"], r["sessions"]) for r in channels["data"]["rows"]] == [
        ("Direct", 40),
        ("Organic Search", 35),
    ]
    assert channels["data"]["rows"][0]["previous"]["sessions"] == 10
    assert channels["data"]["rows"][1]["previous"] is None
    assert [(r["source"], r["medium"], r["sessions"]) for r in sources["data"]["rows"]] == [
        ("(direct)", "(none)", 40),
        ("google", "organic", 30),
        ("bing", "organic", 5),
    ]
    assert [(r["url_id"], r["url"], r["sessions"]) for r in pages["data"]["rows"]] == [
        (page, "https://example.com/pricing", 10)
    ]
    assert pages["meta"]["landing_pages_through"] == TO
    assert channels["meta"]["groups_total"] == 2


async def test_limit_cuts_the_rows_and_groups_total_says_how_many_there_were(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _world(resources, migrated)
    integration = await _integration(migrated, workspace, project)
    for number in range(5):
        await _row(
            migrated, workspace, project, integration, FROM, "Referral", 10 + number,
            source=f"site{number}.com", medium="referral",
        )  # fmt: skip

    body = await _ok(
        api,
        workspace,
        project,
        owner,
        **{"from": FROM, "to": TO, "group_by": "source", "limit": "2"},
    )

    assert [r["source"] for r in body["data"]["rows"]] == ["site4.com", "site3.com"]
    assert body["meta"]["groups_total"] == 5


async def test_landing_pages_that_were_never_stored_say_so(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _world(resources, migrated)
    integration = await _integration(migrated, workspace, project, landing_through=None)
    await _row(migrated, workspace, project, integration, FROM, "Direct", 3)

    body = await _ok(
        api, workspace, project, owner, **{"from": FROM, "to": TO, "group_by": "landing_page"}
    )

    assert body["data"]["rows"] == []
    assert body["meta"]["landing_pages_through"] is None
    assert "Landing pages are not collected yet." in body["meta"]["notes"]


async def test_the_default_window_is_the_28_days_ending_today(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _world(resources, migrated)

    body = await _ok(api, workspace, project, owner)

    window = body["meta"]["window"]
    first, last = date.fromisoformat(window["from"]), date.fromisoformat(window["to"])
    assert (last - first).days + 1 == 28
    assert window["timezone"] == "UTC"


async def test_bad_windows_and_values_are_422_and_a_stranger_project_is_404(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _world(resources, migrated)

    reversed_window = await _get(api, workspace, project, owner, **{"from": TO, "to": FROM})
    too_large = await _get(api, workspace, project, owner, **{"from": "2026-01-01", "to": TO})
    bad_group = await _get(api, workspace, project, owner, group_by="assistant")
    no_limit = await _get(api, workspace, project, owner, limit="0")
    huge_limit = await _get(api, workspace, project, owner, limit="101")
    stranger = await _get(api, workspace, uuid.uuid4(), owner)

    assert problem(reversed_window) == (422, "validation_failed")
    assert problem(too_large) == (422, "window_too_large")
    assert problem(bad_group) == (422, "validation_failed")
    assert problem(no_limit) == (422, "validation_failed")
    assert problem(huge_limit) == (422, "validation_failed")
    assert problem(stranger) == (404, "not_found")


async def test_a_caller_of_another_workspace_is_refused(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, _ = await _world(resources, migrated)
    outsider = await member(resources, migrated, await make_workspace(migrated), "owner")

    response = await _get(api, workspace, project, outsider)

    assert response.status_code in (403, 404)


async def test_a_role_without_data_read_is_403_and_a_viewer_reads(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, _ = await _world(resources, migrated)
    viewer = await member(resources, migrated, workspace, "viewer")
    billing = await member(resources, migrated, workspace, "billing")

    allowed = await _get(api, workspace, project, viewer)
    refused = await _get(api, workspace, project, billing)
    unauthenticated = await api.get(project_url(workspace, project, "fp", "traffic"))

    assert allowed.status_code == 200, allowed.text
    assert problem(refused) == (403, "forbidden")
    assert problem(unauthenticated) == (401, "unauthenticated")
