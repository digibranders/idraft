"""Sync now: a person asks for a sync of a property (spec 2026-12-01 section 4.2)."""

from __future__ import annotations

from typing import Any
from uuid import UUID

import pytest

from tests.api.auth.support import execute, fetchrow
from tests.api.integrations.support import Harness, World, project_url
from tests.api.integrations.test_sync_state import _imported
from tests.api.integrations.test_sync_state import _property as _new_property


async def _property(google: Harness) -> tuple[Any, str]:
    """A property whose first import is done, so a sync can be asked for."""
    world, integration = await _new_property(google)
    await _imported(google, integration)
    return world, integration


async def _press(google: Harness, world: World, integration: str, caller: Any = None) -> Any:
    who = world.editor if caller is None else caller
    return await google.api.post(
        project_url(world, "integrations", integration, "sync"), headers=who.headers
    )


async def _set(google: Harness, integration: str, assignment: str) -> None:
    await execute(
        google.pg, f"UPDATE fp.integrations SET {assignment} WHERE id = $1", UUID(integration)
    )


async def test_a_press_records_the_request_and_answers_pending(google: Harness) -> None:
    world, integration = await _property(google)

    response = await _press(google, world, integration)

    assert response.status_code == 202, response.text
    assert response.json()["data"]["refresh"]["state"] == "pending"
    row = await fetchrow(
        google.pg, "SELECT sync_requested_at FROM fp.integrations WHERE id = $1", UUID(integration)
    )
    assert row["sync_requested_at"] is not None


async def test_a_second_press_is_refused_while_the_first_is_open(google: Harness) -> None:
    world, integration = await _property(google)
    assert (await _press(google, world, integration)).status_code == 202

    response = await _press(google, world, integration)

    assert response.status_code == 409, response.text
    assert response.json()["code"] == "sync_pending"


async def test_a_property_still_on_its_first_import_is_refused_as_already_syncing(
    google: Harness,
) -> None:
    world, integration = await _new_property(google)

    response = await _press(google, world, integration)

    assert (response.status_code, response.json()["code"]) == (409, "sync_pending")


async def test_a_first_import_that_failed_can_be_asked_again(google: Harness) -> None:
    world, integration = await _new_property(google)
    await _set(google, integration, "last_error = 'quota'")

    assert (await _press(google, world, integration)).status_code == 202


async def test_a_request_the_worker_never_took_can_be_asked_again(google: Harness) -> None:
    world, integration = await _property(google)
    await _set(google, integration, "sync_requested_at = now() - interval '16 minutes'")

    assert (await _press(google, world, integration)).status_code == 202


async def test_a_press_just_after_a_pass_is_told_how_long_to_wait(google: Harness) -> None:
    world, integration = await _property(google)
    await _set(google, integration, "last_attempt_at = now() - interval '1 minute'")

    response = await _press(google, world, integration)

    assert response.status_code == 429, response.text
    body = response.json()
    assert body["code"] == "sync_cooldown"
    assert 1 <= body["retry_after_seconds"] <= 240
    assert response.headers["Retry-After"] == str(body["retry_after_seconds"])


async def test_a_press_five_minutes_after_a_pass_goes_ahead(google: Harness) -> None:
    world, integration = await _property(google)
    await _set(google, integration, "last_attempt_at = now() - interval '5 minutes 1 second'")

    assert (await _press(google, world, integration)).status_code == 202


@pytest.mark.parametrize(
    ("assignment", "reason"),
    [
        ("status = 'disabled'", "disabled"),
        ("status = 'reauth_required'", "reauth_required"),
        ("status = 'error'", "property_error"),
    ],
)
async def test_a_property_that_cannot_sync_says_why(
    google: Harness, assignment: str, reason: str
) -> None:
    world, integration = await _property(google)
    await _set(google, integration, assignment)

    response = await _press(google, world, integration)

    assert response.status_code == 409, response.text
    body = response.json()
    assert (body["code"], body["reason"]) == ("sync_unavailable", reason)


async def test_a_connection_that_needs_a_sign_in_blocks_the_sync(google: Harness) -> None:
    world, integration = await _property(google)
    await execute(
        google.pg,
        "UPDATE fp.connections SET status = 'reauth_required' WHERE workspace_id = $1",
        world.workspace.id,
    )

    response = await _press(google, world, integration)

    assert (response.status_code, response.json()["reason"]) == (409, "reauth_required")


async def test_a_paused_project_is_not_synced(google: Harness) -> None:
    world, integration = await _property(google)
    await execute(
        google.pg, "UPDATE core.projects SET status = 'paused' WHERE id = $1", world.project_id
    )

    response = await _press(google, world, integration)

    assert (response.status_code, response.json()["reason"]) == (409, "project_paused")


async def test_a_viewer_may_not_ask_and_an_unknown_property_is_not_found(google: Harness) -> None:
    world, integration = await _property(google)

    assert (await _press(google, world, integration, world.viewer)).status_code == 403
    missing = "0192d1a8-e00f-7a10-8e0f-00000000dead"
    assert (await _press(google, world, missing)).status_code == 404


async def test_the_press_is_in_the_audit_log(google: Harness) -> None:
    world, integration = await _property(google)
    await _press(google, world, integration)

    row = await fetchrow(
        google.pg,
        "SELECT count(*) AS n FROM ops.audit_logs "
        "WHERE action = 'integration.sync_requested' AND target_id = $1",
        integration,
    )
    assert row["n"] == 1
