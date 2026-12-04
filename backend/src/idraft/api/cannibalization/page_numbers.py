"""A keyword's Search Console numbers on each of its pages (the drawer's pages table): the
stored facts from the service, one call to Google within this process's budget, and the shares
among the keyword's own pages. A busy budget is the caller's to hear about (`429 gsc_busy`)."""

from __future__ import annotations

from collections.abc import Callable
from uuid import UUID

from idraft.api.cannibalization import search_console as console
from idraft.api.cannibalization.service import CannibalizationService, console_block
from idraft.api.fp.live import LiveGoogle, LiveStateError
from idraft.api.problems import ServiceUnavailableError
from idraft.api.schemas.cannibalization import (
    CannKeywordSearchConsole,
    CannPageNumbers,
    CannSearchConsole,
    DeviceName,
)
from idraft.api.workspaces.access import WorkspaceAccess
from idraft.collectors.gsc_store import IntegrationFacts

type LiveFactory = Callable[[IntegrationFacts], LiveGoogle | None]


async def keyword_search_console(
    service: CannibalizationService,
    access: WorkspaceAccess,
    project_id: UUID,
    tracked_keyword_id: UUID,
    *,
    device: DeviceName,
    days: int,
    live: LiveFactory,
) -> CannKeywordSearchConsole:
    inputs = await service.page_number_inputs(
        access, project_id, tracked_keyword_id, device=device, days=days
    )
    if inputs.period is None or inputs.facts is None:
        return CannKeywordSearchConsole(search_console=console_block(inputs.scope, None), pages=[])
    google = live(inputs.facts)
    if google is None:
        raise ServiceUnavailableError(
            "Search Console is not available on this installation.", code="google_unavailable"
        )
    try:
        numbers = await console.fetch_page_numbers(
            google.query,
            integration_id=inputs.facts.integration_id,
            tracked_keyword_id=tracked_keyword_id,
            normalized_text=inputs.series.normalized_text,
            country_iso=inputs.series.country_iso,
            device=device,
            period=inputs.period,
            pages=inputs.pages,
        )
    except LiveStateError as refused:
        return CannKeywordSearchConsole(
            search_console=CannSearchConsole(state=refused.state, date_from=None, date_to=None),
            pages=[],
        )
    impressions = sum(n.impressions for n in numbers.values())
    clicks = sum(n.clicks for n in numbers.values())
    return CannKeywordSearchConsole(
        search_console=console_block(inputs.scope, inputs.period),
        pages=[
            CannPageNumbers(
                url_id=str(page),
                impressions=n.impressions,
                clicks=n.clicks,
                position=n.position,
                impression_share=console.share(n.impressions, impressions),
                click_share=console.share(n.clicks, clicks),
            )
            for page, n in numbers.items()
        ],
    )
