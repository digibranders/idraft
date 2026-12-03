"""The site footprint tick is registered only when asked for (WP-78 task 8)."""

from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import replace
from datetime import timedelta

import httpx
import pytest
from pydantic import SecretStr
from redis.asyncio import Redis

from idraft.config.settings import Settings
from idraft.db.engine import create_engine, create_session_factory
from idraft.worker.app import WorkerContext
from idraft.worker.assembly import assemble
from idraft.worker.queues import Queues
from tests.api.auth.support import execute
from tests.collectors.support import empty_ledger
from tests.conftest import PostgresServer


@pytest.fixture
async def context(
    worker_settings: Settings, redis: Redis, migrated: PostgresServer
) -> AsyncIterator[WorkerContext]:
    await empty_ledger(migrated)
    engine = create_engine(worker_settings)
    queues = Queues(worker_settings.redis_url.get_secret_value(), redis)
    yield WorkerContext(
        settings=worker_settings,
        engine=engine,
        sessions=create_session_factory(engine),
        redis=redis,
        queues=queues,
    )
    await queues.shutdown()
    await engine.dispose()


def _configured(
    context: WorkerContext, http: httpx.AsyncClient, *, credentials: bool = True, **changes: object
) -> WorkerContext:
    update: dict[str, object] = {"installation_id": "test", **changes}
    if credentials:
        update["dataforseo_login"] = SecretStr("owner@example.com")
        update["dataforseo_password"] = SecretStr("password")
    settings = context.settings.model_copy(update=update)
    return replace(context, settings=settings, http=http)


async def test_the_footprint_tick_is_off_when_the_flag_is_off_even_with_credentials(
    context: WorkerContext,
) -> None:
    asked: list[httpx.Request] = []

    def nothing_may_be_asked(request: httpx.Request) -> httpx.Response:
        asked.append(request)
        return httpx.Response(500)

    async with httpx.AsyncClient(transport=httpx.MockTransport(nothing_may_be_asked)) as http:
        ticks = {
            tick.name for tick in assemble(_configured(context, http, footprint_enabled=False))
        }
    assert "footprint" not in ticks
    assert asked == []


async def test_the_footprint_tick_needs_credentials_too(context: WorkerContext) -> None:
    async with httpx.AsyncClient(
        transport=httpx.MockTransport(lambda _r: httpx.Response(500))
    ) as http:
        ticks = {
            tick.name
            for tick in assemble(
                _configured(context, http, credentials=False, footprint_enabled=True)
            )
        }
    assert "footprint" not in ticks


async def test_the_footprint_tick_runs_every_minute_and_asks_the_provider_nothing_when_idle(
    context: WorkerContext, migrated: PostgresServer
) -> None:
    # Projects of other tests may have the feature on, and one may be in its slot.
    await execute(migrated, "UPDATE core.projects SET settings = settings - 'site_footprint'")
    await execute(migrated, "TRUNCATE ai.footprint_reads CASCADE")
    asked: list[httpx.Request] = []

    def record(request: httpx.Request) -> httpx.Response:
        asked.append(request)
        return httpx.Response(500)

    async with httpx.AsyncClient(transport=httpx.MockTransport(record)) as http:
        ticks = {
            tick.name: tick for tick in assemble(_configured(context, http, footprint_enabled=True))
        }
        assert (ticks["footprint"].interval, ticks["footprint"].lock_ttl) == (
            timedelta(seconds=60),
            timedelta(seconds=55),
        )
        await ticks["footprint"].action()
    # No project has the feature on and nothing is queued: no call at all.
    assert asked == []
