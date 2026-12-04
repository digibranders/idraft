"""What the Fan-out queries page reads of the pages ChatGPT retrieved while answering
(`GET .../ai/retrieval-results`, WP-57 BE-SOURCES-13): domains, or pages, by the answers that
retrieved them and the answers that went on to cite them."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from idraft.api.pagination import OffsetPageInfo
from idraft.api.schemas.ai_sources import DOMAIN_MAX, TITLE_MAX, DomainRole
from idraft.api.schemas.metrics import MetricWindow
from idraft.domain.ai_engines import EngineCode

RetrievalLevel = Literal["domain", "page"]
RetrievalSort = Literal[
    "-retrieved",
    "retrieved",
    "-cited",
    "cited",
    "-fanout_queries",
    "fanout_queries",
    "name",
    "-name",
]
# `never`: retrieved in at least one answer and cited in none.
RetrievalCited = Literal["never"]


class RetrievalRow(BaseModel):
    registrable_domain: str = Field(max_length=DOMAIN_MAX)
    domain_role: DomainRole
    role_entity_id: UUID | None
    url_id: int | None = Field(default=None, description="`level=page` only.")
    url: str | None = Field(default=None, description="`level=page` only: the canonical URL.")
    title: str | None = Field(
        default=None,
        max_length=TITLE_MAX,
        description="`level=page` only: the newest title an answer gave the page.",
    )
    retrieved: int = Field(description="Answers that retrieved it.")
    cited: int = Field(
        description="Of those, the answers that cited it (at domain level, any of its pages)."
    )
    pages: int | None = Field(
        default=None, description="`level=domain` only: different pages retrieved."
    )
    fanout_queries: int = Field(
        description="Different fan-out queries issued in the answers that retrieved it. The "
        "provider does not say which query found which page: an association, not a cause."
    )
    first_seen_at: datetime
    last_seen_at: datetime


class RetrievalMeta(BaseModel):
    window: MetricWindow
    engine_codes: list[EngineCode]
    level: RetrievalLevel
    answers: int = Field(description="Valid answers in scope.")
    answers_with_fanout: int = Field(description="Of those, the answers that issued a query.")
    answers_with_retrieval: int = Field(
        description="Of those, the answers with a stored retrieved page: the denominator of "
        "`retrieved`."
    )
    answers_not_stored: int = Field(
        description="Of those, the answers whose search the provider listed results for and "
        "that have none stored: the backfill has not reached them, so the rows are partial."
    )
    engines_without_fanout: list[EngineCode] = Field(
        description="Engines that do not show their searches: not exposed, never zero."
    )


class RetrievalPage(BaseModel):
    data: list[RetrievalRow]
    page: OffsetPageInfo
    meta: RetrievalMeta
