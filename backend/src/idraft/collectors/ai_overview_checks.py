"""The Google AI Overview check (spec docs/superpowers/specs/2026-12-05-monthly-collection-
schedule-design.md, section 4.5): its own workload and schedule, every second day with the AI
prompts.

One Google organic task per active tracked keyword (and device) of a project that has the
`google_ai_overview` engine on, at depth 10, asking for the AI Overview to be loaded and for
nothing else (no resolving pass). The answer is read for the overview only: it becomes an
`ai.observations` row and its facts (`ai_overview_ingest.write_observation`) and the
`aio_*` columns of the keyword's state. It is never a rank: no rank observation, no current
results, no rank event (only the four AI Overview events), no drop confirmation, and no rank column of the state moves. The
snapshot it leaves is marked `inconclusive` with the reason `ai_overview_check`, as the live
diagnostic is, because a top 10 that lacks the site says nothing about where the site ranks.

A different workload from `seo_rank` on purpose: everything that reads rank tasks (the new
keyword quiet period, the drop confirmation, the daily plan, rank health) filters on the
workload, so none of it can see these tasks.
"""

from __future__ import annotations

import hashlib
from collections.abc import Mapping, Sequence
from datetime import date
from decimal import ROUND_DOWN, Decimal
from typing import Any, Final
from uuid import UUID

import structlog
from sqlalchemy import and_, exists, func, select, update
from sqlalchemy.dialects.postgresql import insert as upsert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.collectors.ai_context import AiContextCache
from idraft.collectors.ai_overview_ingest import ENGINE, write_observation
from idraft.collectors.ingest_waits import IngestReport
from idraft.collectors.ledger import FetchedTask, LedgerTask, NewTask, TaskRef
from idraft.collectors.registry import Plan, ScheduleWindow
from idraft.collectors.seo_rank import (
    KEYWORD_MAX,
    SUBJECT_TYPE,
    Subject,
    estimate,
    parse_subject,
    queue_of,
    serp_requests,
    subject_id,
    tracks_own_site,
)
from idraft.collectors.seo_rank_context import load_context
from idraft.collectors.seo_rank_ingest import (
    INGEST_LIMIT,
    insert_events,
    insert_snapshot,
    keyword_ref,
)
from idraft.collectors.seo_rank_ingest import ingest as ingest_serps
from idraft.collectors.seo_rank_rows import (
    TaskFacts,
    build_rows,
    echo_of,
    mark_inconclusive,
    snapshot_time,
    urls_of,
)
from idraft.db import dictionaries
from idraft.db.tables import (
    ai_project_engines,
    keywords,
    projects,
    tracked_keyword_state,
    tracked_keywords,
    workspaces,
)
from idraft.domain.tasks import scheduled_for
from idraft.domain.workloads import TaskWorkload
from idraft.providers.contract import CanonicalRequest
from idraft.providers.dataforseo.provider import CODE as DATAFORSEO
from idraft.providers.dataforseo.serp import SERP_ORGANIC
from idraft.providers.dataforseo.serp_parse import NormalizedSerp
from idraft.ranks.events import aio_events
from idraft.ranks.resolve import own_side, resolve_serp
from idraft.storage.raw import ObjectStore

WORKLOAD: Final = TaskWorkload.AI_OVERVIEW
ADAPTER: Final = "dataforseo_serp_google_organic_task@1"
# The overview sits in the first page of results; ten are all the check needs.
DEPTH: Final = 10
REASON: Final = "ai_overview_check"
_log = structlog.get_logger(__name__)


def engine_on() -> Any:
    """The project's Google AI Overview engine is on, for a statement over `tracked_keywords`."""
    e, t = ai_project_engines.c, tracked_keywords.c
    return exists().where(
        e.workspace_id == t.workspace_id,
        e.project_id == t.project_id,
        e.engine_code == ENGINE,
        e.is_enabled,
    )


async def select_subjects(db: AsyncSession, window: ScheduleWindow) -> list[Subject]:
    """The project's active Google tracked keywords, once each at depth 10, when the project has
    the engine on and the schedule selects everything (`{"all": true}`; no other selector is
    meant for this check)."""
    if not window.selector.get("all"):
        return []
    t, k, p = tracked_keywords.c, keywords.c, projects.c
    rows = await db.execute(
        select(t.id, t.location_id)
        .select_from(
            tracked_keywords.join(
                keywords, and_(k.id == t.keyword_id, k.workspace_id == t.workspace_id)
            )
            .join(projects, and_(p.id == t.project_id, p.workspace_id == t.workspace_id))
            .join(workspaces, workspaces.c.id == t.workspace_id)
        )
        .where(
            t.workspace_id == window.workspace_id,
            t.project_id == window.project_id,
            t.deleted_at.is_(None),
            t.is_active,
            t.search_engine == "google",
            p.deleted_at.is_(None),
            func.char_length(k.text) <= KEYWORD_MAX,
            tracks_own_site(),
            engine_on(),
        )
    )
    return sorted(
        (Subject(row.id, row.location_id, DEPTH) for row in rows),
        key=lambda s: (s.location_id, str(s.tracked_keyword_id)),
    )


def new_tasks(subjects: Sequence[Subject], window: ScheduleWindow) -> list[NewTask]:
    """One task per subject, each at its own place in the window."""
    queue = queue_of(window.provider_mode, window.selector)
    return [
        NewTask(
            subject_type=SUBJECT_TYPE,
            subject_id=subject_id(subject.tracked_keyword_id, subject.depth),
            engine_code=None,
            location_id=subject.location_id,
            replicate_index=1,
            depth=subject.depth,
            request_fingerprint=hashlib.sha256(
                f"aio:{subject.tracked_keyword_id}:{subject.depth}:{subject.location_id}:{queue}".encode()
            ).digest(),
            provider_code=DATAFORSEO,
            provider_endpoint=SERP_ORGANIC,
            scheduled_for=scheduled_for(
                window_start=window.window_start,
                subject_id=str(subject.tracked_keyword_id),
                workload=WORKLOAD.value,
                window_hours=window.window_hours,
            ),
        )
        for subject in subjects
    ]


class AiOverviewWorkload:
    """Plans the AI Overview check for a schedule's window and builds its SERP requests."""

    name: Final = WORKLOAD

    async def plan(self, db: AsyncSession, window: ScheduleWindow) -> Plan:
        subjects = await select_subjects(db, window)
        queue = queue_of(window.provider_mode, window.selector)
        cost = await estimate(
            db, subjects, queue=queue, on=window.window_start.date(), ai_overview=True
        )
        snapshot: dict[str, Any] = {
            "adapter": ADAPTER,
            "provider_mode": window.provider_mode,
            "queue": queue,
            "selector": dict(window.selector),
        }
        if cost is None:
            # Nothing is planned without a price to check the budget against.
            return Plan(tasks=[], estimated_cost_usd=Decimal(0), config_snapshot=snapshot)
        return Plan(
            tasks=new_tasks(subjects, window), estimated_cost_usd=cost, config_snapshot=snapshot
        )

    def batch_key(self, task: LedgerTask) -> str:
        """Any of these tasks may go in one `task_post`."""
        return ""

    async def build_requests(
        self, db: AsyncSession, tasks: Sequence[LedgerTask]
    ) -> Mapping[TaskRef, CanonicalRequest]:
        return await serp_requests(db, tasks, ai_overview=True, resolve_poisoned=False)


# A check every second day: 365 / 2 a year over 12 months (about 15.2 a month).
CHECKS_A_MONTH: Final = Decimal(365) / Decimal(2) / Decimal(12)


async def monthly_cost(db: AsyncSession, keywords: int, *, on: date) -> Decimal | None:
    """What the AI Overview check of this many keywords costs a month by the price book (a page
    and the AI Overview a check, on the standard queue), rounded down to the cent. None when the
    book has no price."""
    per_check = await estimate(
        db, [Subject(UUID(int=0), 0, DEPTH)], queue="standard", on=on, ai_overview=True
    )
    if per_check is None:
        return None
    return (per_check * keywords * CHECKS_A_MONTH).quantize(Decimal("0.01"), rounding=ROUND_DOWN)


async def _engine_is_on(db: AsyncSession, workspace_id: UUID, project_id: UUID) -> bool:
    e = ai_project_engines.c
    found = await db.execute(
        select(e.project_id).where(
            e.workspace_id == workspace_id,
            e.project_id == project_id,
            e.engine_code == ENGINE,
            e.is_enabled,
        )
    )
    return found.first() is not None


async def keep(
    db: AsyncSession, task: FetchedTask, serp: NormalizedSerp, contexts: AiContextCache
) -> None:
    """One task's AI Overview facts, and nothing a rank is read from. A keyword deleted since,
    a project whose engine was turned off since, or a project with no own entity gets nothing."""
    parsed = parse_subject(task.subject_id)
    if parsed is None:
        return
    tracked_keyword_id = parsed[0]
    keyword = await keyword_ref(db, task, tracked_keyword_id)
    if keyword is None or not await _engine_is_on(db, task.workspace_id, task.project_id):
        return
    context = await load_context(
        db,
        workspace_id=task.workspace_id,
        project_id=task.project_id,
        tracked_keyword_id=tracked_keyword_id,
    )
    if not any(entity.role == "own" for entity in context.entities):
        _log.warning("overview check has no own entity to look for", task=task.ref.id)
        return
    echo = echo_of(serp)
    observed_at = snapshot_time(serp.observed_at, task.fetched_at)
    resolved = resolve_serp(serp, context.resolver, context.entities, depth_requested=echo.depth)
    url_rows = await dictionaries.urls_for(db, urls_of(serp, resolved))
    rows = mark_inconclusive(
        build_rows(
            serp,
            resolved,
            url_rows,
            keyword=keyword,
            task=TaskFacts(
                task_id=task.ref.id,
                raw_payload_id=task.raw_payload_id,
                fetched_at=task.fetched_at,
                provider_code=task.provider_code,
                provider_endpoint=task.provider_endpoint,
                provider_task_id=task.provider_task_id,
                location_id=task.location_id,
                cost_usd=task.cost_usd,
            ),
            observed_at=observed_at,
        ),
        reason=REASON,
    )
    snapshot_id = await insert_snapshot(db, rows)
    if snapshot_id is None:
        return  # this task has its snapshot already
    await write_observation(
        db, contexts, snapshot=rows.snapshot, snapshot_id=snapshot_id, overview=serp.ai_overview
    )
    side = own_side(resolved, serp)
    state = tracked_keyword_state.c
    await db.execute(
        upsert(tracked_keyword_state)
        .values(
            tracked_keyword_id=tracked_keyword_id,
            workspace_id=task.workspace_id,
            project_id=task.project_id,
        )
        .on_conflict_do_nothing(index_elements=[state.tracked_keyword_id])
    )
    before = (
        await db.execute(
            select(state.has_ai_overview, state.cited_in_ai_overview, state.aio_observed_at)
            .where(
                state.tracked_keyword_id == tracked_keyword_id,
                state.workspace_id == task.workspace_id,
            )
            .with_for_update()
        )
    ).one()
    if before.aio_observed_at is not None and before.aio_observed_at >= observed_at:
        return  # an answer read late does not rewind the AI Overview columns
    has_overview = None if side.aio_state == "unknown" else side.aio_state != "absent"
    # Only the AI Overview columns: no rank column of the state moves.
    await db.execute(
        update(tracked_keyword_state)
        .where(
            state.tracked_keyword_id == tracked_keyword_id,
            state.workspace_id == task.workspace_id,
        )
        .values(
            aio_state=side.aio_state,
            has_ai_overview=has_overview,
            cited_in_ai_overview=side.cited_in_ai_overview,
            aio_citation_position=side.aio_citation_position,
            aio_observed_at=observed_at,
        )
    )
    # The four AI Overview events, against the keyword's previous AI Overview state, in the same
    # table and shape as before. They are the only rows this check writes to `rank_events`.
    drafts = aio_events(
        was=before.has_ai_overview,
        now=has_overview,
        cited_was=before.cited_in_ai_overview,
        cited_now=side.cited_in_ai_overview,
    )
    await insert_events(db, task, tracked_keyword_id, context, snapshot_id, observed_at, drafts)


async def ingest(
    sessions: async_sessionmaker[AsyncSession], store: ObjectStore, *, limit: int = INGEST_LIMIT
) -> IngestReport:
    """Read fetched AI Overview checks, one task at a time (the rank ingest's loop, with this
    workload and what it keeps)."""
    return await ingest_serps(sessions, store, limit=limit, workload=WORKLOAD, keep=keep)
