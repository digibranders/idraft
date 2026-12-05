from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from datetime import date, timedelta

import httpx
import pytest
from asgi_lifespan import LifespanManager
from fastapi import FastAPI

from idraft.api.ai import sources, summary
from idraft.api.main import create_app
from idraft.api.resources import Resources
from idraft.config.settings import Settings
from tests.api.auth.support import RecordingEmailSender, probes
from tests.api.workspaces.support import workspace_probes
from tests.collectors.test_fetching import MemoryStore
from tests.conftest import BASE_URL


@pytest.fixture
def mailbox() -> RecordingEmailSender:
    return RecordingEmailSender()


@pytest.fixture
def import_store() -> MemoryStore:
    """Where the application keeps the sources of keyword imports."""
    return MemoryStore()


@pytest.fixture
async def auth_app(
    app_settings: Settings, mailbox: RecordingEmailSender, import_store: MemoryStore
) -> AsyncIterator[FastAPI]:
    application = create_app(app_settings, email_sender=mailbox, import_store=import_store)
    application.include_router(probes)
    application.include_router(workspace_probes)
    async with LifespanManager(application):
        # Throttle counters and cached sessions of earlier tests must not decide this one.
        await application.state.resources.redis.flushdb()
        yield application


@pytest.fixture
def resources(auth_app: FastAPI) -> Resources:
    found = auth_app.state.resources
    assert isinstance(found, Resources)
    return found


@pytest.fixture
async def api(auth_app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    """A client that behaves like the web app: same origin, and it says so."""
    transport = httpx.ASGITransport(app=auth_app, raise_app_exceptions=False)
    async with httpx.AsyncClient(
        transport=transport, base_url=BASE_URL, headers={"Origin": BASE_URL}
    ) as client:
        yield client


AppFactory = Callable[..., AbstractAsyncContextManager[httpx.AsyncClient]]


@pytest.fixture
def client_for(app_settings: Settings, mailbox: RecordingEmailSender) -> AppFactory:
    """A client for an application with some settings changed, for example open registration."""

    @asynccontextmanager
    async def build(
        *, http_transport: httpx.AsyncBaseTransport | None = None, **changes: object
    ) -> AsyncIterator[httpx.AsyncClient]:
        application = create_app(
            app_settings.model_copy(update=changes),
            email_sender=mailbox,
            http_transport=http_transport,
        )
        application.include_router(probes)
        application.include_router(workspace_probes)
        async with LifespanManager(application):
            await application.state.resources.redis.flushdb()
            transport = httpx.ASGITransport(app=application, raise_app_exceptions=False)
            async with httpx.AsyncClient(
                transport=transport, base_url=BASE_URL, headers={"Origin": BASE_URL}
            ) as client:
                yield client

    return build


@pytest.fixture
def calendar_months() -> None:
    """Ask for it to keep the calendar rule of `previous_period` (a whole month or a month to
    date is compared by month). Without it `equal_days` pins the period compared with."""


@pytest.fixture(autouse=True)
def equal_days(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch) -> None:
    """Most API tests write their windows as days before today, which on some days of the month
    start on the 1st and would be compared by month: so, unless a test asks for `calendar_months`
    (and gives fixed dates), `previous_period` is as many days just before the window."""
    if "calendar_months" in request.fixturenames:
        return

    def just_before(first: date, last: date) -> tuple[date, date]:
        return first - ((last - first) + timedelta(days=1)), first - timedelta(days=1)

    monkeypatch.setattr(summary, "previous_window", just_before)
    monkeypatch.setattr(sources, "previous_window", just_before)
