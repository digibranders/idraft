"""A project with real captured footprint reads, and the service on the API's sessions (WP-78)."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.api.ai.site_footprint import SiteFootprintService
from idraft.api.auth.sessions import SessionContext
from idraft.api.permissions import Role
from idraft.api.resources import Resources
from idraft.api.workspaces.access import WorkspaceAccess
from idraft.domain.retries import ProviderErrorKind
from idraft.providers.contract import ProviderCallError, ProviderError
from idraft.providers.dataforseo.llm_mentions import Market
from tests.api.auth.support import Workspace, execute
from tests.collectors.footprint_support import captured, open_project, store_capture
from tests.collectors.rank_support import _entity
from tests.collectors.support import Project
from tests.conftest import PostgresServer

OWN = "eventussecurity.com"
ADDED = "cleanstart.com"
COMPETITOR = "cybernx.com"


@dataclass(frozen=True)
class World:
    workspace: Workspace
    project: uuid.UUID


class Markets:
    """The provider's markets, or None when they cannot be known."""

    def __init__(self, markets: tuple[Market, ...] | None) -> None:
        self._markets = markets

    async def locations_and_languages(self) -> tuple[Market, ...]:
        if self._markets is None:
            raise ProviderCallError(
                ProviderError(kind=ProviderErrorKind.PROVIDER_ERROR, message="down")
            )
        return self._markets


def access_for(workspace: Workspace) -> WorkspaceAccess:
    now = datetime.now(UTC)
    return WorkspaceAccess(
        session=SessionContext(
            session_id=uuid.uuid4(),
            user_id=uuid.uuid4(),
            state="active",
            fresh_until=None,
            idle_expires_at=now + timedelta(days=1),
            absolute_expires_at=now + timedelta(days=1),
            last_seen_at=now,
        ),
        workspace_id=workspace.id,
        role=Role.VIEWER,
        project_ids=None,
    )


def service_for(
    resources: Resources, *, enabled: bool = True, markets: Markets | None = None
) -> SiteFootprintService:
    return SiteFootprintService(sessions=resources.sessions, enabled=enabled, markets=markets)


async def _domain(pg: PostgresServer, host: str) -> str:
    """The domain row of `host`, made if it is not there; returns the host."""
    await execute(
        pg,
        "INSERT INTO core.domains (host, registrable_domain, public_suffix) VALUES ($1, $1, 'com') "
        "ON CONFLICT (host) DO NOTHING",
        host,
    )
    return host


async def build_world(
    pg: PostgresServer, worker: async_sessionmaker[AsyncSession], *, read: bool = True
) -> World:
    """A project of eventussecurity.com that tracks cybernx.com, has one added brand
    (cleanstart.com), and the two captured reads stored for the own site and the added brand."""
    await execute(pg, "TRUNCATE ai.footprint_reads CASCADE")
    workspace, project = await open_project(pg)
    await execute(
        pg,
        "UPDATE core.projects SET primary_domain_id = "
        "(SELECT id FROM core.domains WHERE host = $1) WHERE id = $2",
        await _domain(pg, OWN),
        project,
    )
    await _entity(pg, Project(workspace.id, project), "Cybernx", COMPETITOR, "competitor")
    await execute(
        pg,
        "INSERT INTO ai.footprint_brands (workspace_id, project_id, domain) VALUES ($1, $2, $3)",
        workspace.id,
        project,
        ADDED,
    )
    if read:
        await store_capture(pg, worker, workspace, project, captured(), trigger="monthly")
        await store_capture(pg, worker, workspace, project, captured("fp-raw-cleanstart.js"))
    return World(workspace, project)
