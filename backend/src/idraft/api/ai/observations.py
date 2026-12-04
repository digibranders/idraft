"""AI answers as the API shows them (docs/19 section 3.7.6): a page of observations with their
facts, one observation with its citations and mentions, and its raw answer."""

from __future__ import annotations

from collections.abc import Callable
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any, Final
from urllib.parse import urlsplit
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi.exceptions import RequestValidationError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.api.ai import answer_diff
from idraft.api.ai import observation_repository as repository
from idraft.api.ai.observation_repository import ObservationFilter
from idraft.api.pagination import (
    CursorParams,
    cursor_instant,
    decode_cursor,
    encode_cursor,
    invalid_cursor,
)
from idraft.api.problems import NotFoundError, WindowTooLargeError
from idraft.api.ranks.repository import project_zone
from idraft.api.ranks.service import read_stored_answer, request_bounds
from idraft.api.schemas.ai import (
    CitationOut,
    MentionOut,
    ObservationDetail,
    ObservationFacts,
    ObservationSummary,
    Outcome,
    PromptSubject,
)
from idraft.api.schemas.ai_evidence import AnswerCompare
from idraft.api.workspaces.access import WorkspaceAccess
from idraft.db.engine import workspace_transaction
from idraft.storage.raw import ObjectStore

# Without `from`, a list covers the last 28 days; no request covers more than 92.
OBSERVATIONS_DAYS: Final = 28
OBSERVATIONS_MAX_DAYS: Final = 92


@dataclass(frozen=True, slots=True)
class ObservationPageResult:
    rows: list[ObservationSummary]
    next_cursor: str | None


def _outcome(valid: bool, mentioned: bool, cited: bool) -> Outcome | None:
    if not valid:
        return None
    if mentioned:
        return "mentioned_and_cited" if cited else "mentioned_only"
    return "cited_only" if cited else "neither"


def _facts(row: Any) -> ObservationFacts | None:
    if row.derivation_id is None:
        return None
    return ObservationFacts(
        derivation_id=row.derivation_id,
        is_valid=row.is_valid,
        outcome=_outcome(row.is_valid, row.own_mentioned, row.own_domain_cited),
        own_mentioned=row.own_mentioned,
        own_domain_cited=row.own_domain_cited,
        own_mention_order=row.own_mention_order,
        own_prominence=None if row.own_prominence is None else float(row.own_prominence),
        own_citation_count=row.own_citation_count,
        total_citation_count=row.total_citation_count,
        tracked_entities_mentioned=row.tracked_entities_mentioned,
        competitor_mentions=list(row.competitor_mentions),
        competitor_cited=list(row.competitor_cited),
        had_structured_list=row.had_structured_list,
    )


def _summary_fields(row: Any) -> dict[str, Any]:
    return {
        "observation_id": str(row.id),
        "observed_at": row.observed_at,
        "observed_date": row.observed_date,
        "engine_code": row.engine_code,
        "observation_class": row.observation_class,
        "subject": PromptSubject(
            type="prompt",
            prompt_id=row.prompt_id,
            prompt_version_id=row.prompt_version_id,
            version_no=row.version_no,
        ),
        "query_text": row.query_text,
        "run_id": row.collection_run_id,
        "replicate_index": row.replicate_index,
        "location_id": row.location_id,
        "language_code": row.language_code,
        "device": row.device,
        "status": row.status,
        "model_reported": row.model_reported,
        "answer_char_count": row.answer_char_count,
        "citation_count": row.citation_count,
        "fanout_count": row.fanout_count,
        "served_from_cache": row.served_from_cache,
        "facts": _facts(row),
    }


def _web_address(value: object) -> str | None:
    """`value` when it is an http or https address: a provider's string is not trusted as a link."""
    if not isinstance(value, str):
        return None
    try:
        return value if urlsplit(value).scheme.lower() in ("http", "https") else None
    except ValueError:
        return None


def _out_of_range(field: str) -> RequestValidationError:
    return RequestValidationError(
        [{"loc": ("query", field), "type": "out_of_range", "msg": f"`{field}` is out of range."}]
    )


def _window(
    start: datetime | date | None, end: datetime | date | None, zone: ZoneInfo
) -> tuple[datetime, datetime]:
    """The instants a request covers: `from` to `to` (now by default), or the 28 days before
    `to`. A date so near the ends of the calendar that the arithmetic leaves it is a `422`."""
    try:
        since = request_bounds(start, None, zone)[0]
    except (OverflowError, ValueError):
        raise _out_of_range("from") from None
    try:
        until = request_bounds(None, end, zone)[1] or datetime.now(UTC)
        return since or until - timedelta(days=OBSERVATIONS_DAYS), until
    except (OverflowError, ValueError):
        raise _out_of_range("to") from None


def _hex(digest: bytes | memoryview | None) -> str | None:
    """A digest as lowercase hex; None stays None, never a row of zeros."""
    return None if digest is None else bytes(digest).hex()


def _utf16(text: str | None) -> Callable[[int], int]:
    """Code point offsets of `text` as UTF-16 code units: each character past U+FFFF is two."""
    if text is None or all(ord(char) <= 0xFFFF for char in text):
        return lambda offset: offset
    units = [0]
    for char in text:
        units.append(units[-1] + (2 if ord(char) > 0xFFFF else 1))
    return lambda offset: units[min(offset, len(text))]


class ObservationService:
    def __init__(
        self, *, sessions: async_sessionmaker[AsyncSession], raw_store: ObjectStore | None
    ) -> None:
        self._sessions = sessions
        self._raw_store = raw_store

    def _transaction(self, access: WorkspaceAccess) -> AbstractAsyncContextManager[AsyncSession]:
        return workspace_transaction(self._sessions, access.workspace_id, user_id=access.user_id)

    async def page(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        given: ObservationFilter,
        *,
        start: datetime | date | None,
        end: datetime | date | None,
        page: CursorParams,
    ) -> ObservationPageResult:
        async with self._transaction(access) as db:
            zone = await project_zone(db, access.workspace_id, project_id)
        if zone is None:
            raise NotFoundError
        since, until = _window(start, end, ZoneInfo(zone.timezone))
        if until - since > timedelta(days=OBSERVATIONS_MAX_DAYS):
            raise WindowTooLargeError(
                f"A request covers at most {OBSERVATIONS_MAX_DAYS} days.",
                limit_days=OBSERVATIONS_MAX_DAYS,
            )
        scope: dict[str, object] = {
            "project_id": str(project_id),
            "from": start,
            "to": end,
            "engines": sorted(given.engine_codes or []),
            "prompt": given.prompt_id,
            "statuses": sorted(given.statuses or []),
            "is_valid": given.is_valid,
            "outcomes": sorted(given.outcomes or []),
        }
        after: tuple[datetime, int] | None = None
        if page.cursor is not None:
            key = decode_cursor(page.cursor, scope=scope)
            if len(key) != 2 or not isinstance(key[1], int) or key[1] < 0:
                raise invalid_cursor()
            after = (cursor_instant(key[0]), key[1])
        async with self._transaction(access) as db:
            rows = await repository.list_observations(
                db,
                access.workspace_id,
                project_id,
                given,
                since=since,
                until=until,
                after=after,
                limit=page.limit + 1,
            )
        shown = rows[: page.limit]
        next_cursor = None
        if len(rows) > page.limit:
            last = shown[-1]
            next_cursor = encode_cursor([last.observed_at.isoformat(), last.id], scope=scope)
        return ObservationPageResult(
            rows=[ObservationSummary(**_summary_fields(row)) for row in shown],
            next_cursor=next_cursor,
        )

    async def detail(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        observation_id: int,
        observed_at: datetime | None,
    ) -> ObservationDetail:
        async with self._transaction(access) as db:
            row = await repository.get_observation(
                db, access.workspace_id, project_id, observation_id, observed_at
            )
            # This read's subject is a prompt: a Google AI Overview answer has none.
            if row is None or row.prompt_id is None:
                raise NotFoundError
            citations = await repository.citations_of(
                db, access.workspace_id, row.id, row.observed_at
            )
            mentions = (
                []
                if row.derivation_id is None
                else await repository.mentions_of(
                    db, access.workspace_id, row.id, row.observed_at, row.derivation_id
                )
            )
            # The registry row outlives the body: its hash is given after the retention too.
            payload = await repository.raw_payload(db, row.id)
        units = _utf16(row.answer_text)
        extras = row.provider_extras or {}
        return ObservationDetail(
            **_summary_fields(row),
            answer_text=row.answer_text,
            answer_sha256=_hex(row.answer_hash),
            raw_sha256=None if payload is None else _hex(payload.sha256),
            error_code=row.error_code,
            check_url=_web_address(extras.get("check_url")),
            offsets_unit="utf16",
            citations=[
                CitationOut(
                    citation_index=c.citation_index,
                    url=c.canonical_url,
                    raw_url=c.raw_url,
                    host=c.host,
                    title=c.title,
                    source_name=c.source_name,
                    quote=c.quote,
                    citation_kind=c.citation_kind,
                    domain_role=c.domain_role,
                    role_entity_id=c.role_entity_id,
                    occurrences=c.occurrences,
                    first_char_offset=None
                    if c.first_char_offset is None
                    else units(c.first_char_offset),
                    answer_block_index=c.answer_block_index,
                    referral_tag=c.referral_tag,
                    flags=list(c.flags),
                )
                for c in citations
            ],
            mentions=[
                MentionOut(
                    entity_id=m.entity_id,
                    name=m.canonical_name,
                    role=m.role,
                    mention_count=m.mention_count,
                    first_char_offset=units(m.first_char_offset),
                    mention_order=m.mention_order,
                    match_method=m.match_method,
                    mention_status=m.mention_status,
                    confidence=float(m.confidence),
                    evidence_spans=[
                        (units(span.lower), units(span.upper)) for span in m.evidence_spans
                    ],
                )
                for m in mentions
            ],
        )

    async def compare(
        self, access: WorkspaceAccess, project_id: UUID, observation_id: int
    ) -> AnswerCompare:
        """What the answer gained, lost and kept against its baseline (`answer_diff`). The answer
        must be one of the live project in the path; no hint narrows the lookup."""
        async with self._transaction(access) as db:
            latest = await repository.get_observation(
                db, access.workspace_id, project_id, observation_id, None
            )
            if latest is None:
                raise NotFoundError
            return await answer_diff.compare(db, access.workspace_id, project_id, latest)

    async def raw_answer(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        observation_id: int,
        observed_at: datetime | None,
    ) -> bytes:
        """The provider's answer as received. The observation must be one of the project in
        the path: the registry function checks the workspace only."""
        async with self._transaction(access) as db:
            found = await repository.get_observation(
                db, access.workspace_id, project_id, observation_id, observed_at
            )
            if found is None:
                raise NotFoundError
            row = await repository.raw_payload(db, observation_id)
        if row is None:
            raise NotFoundError
        return await read_stored_answer(row, self._raw_store, "observation")
