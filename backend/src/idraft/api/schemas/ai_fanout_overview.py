"""The overview of the Fan-out queries page: how many answers searched, how many queries they
issued, what the platforms show of their searches, and the words and brands the queries say.

A number that cannot be known is null, never zero: a platform that does not show its searches has
null fan-out columns, and a mean over no answer that searched is null."""

from __future__ import annotations

from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from idraft.api.schemas.ai_sources import FanoutMeta
from idraft.domain.ai_engines import EngineCode

ADDED_WORDS_MAX = 12
BRANDS_MAX = 10
BucketLabel = Literal["0", "1", "2", "3", "4", "5+"]


class FanoutTotalsOut(BaseModel):
    answers: int = Field(description="Valid answers in scope on the platforms that show searches.")
    answers_with_fanout: int = Field(description="Of those, the answers that issued a query (F1).")
    answers_truncated: int = Field(
        description="Of those, the answers whose stored list is shorter than the queries they "
        "issued."
    )
    fanout_mean: float | None = Field(
        description="Mean queries per answer that issued at least one (F2); null when none did."
    )
    fanout_max: int | None = Field(
        description="The most queries one answer issued; null when no answer did."
    )
    distinct_queries: int = Field(description="Different fan-out queries (normalized text).")
    answers_with_retrieval: int = Field(
        description="Answers with at least one stored retrieved page."
    )
    answers_not_stored: int = Field(
        description="Answers whose provider listed search results but none is stored yet."
    )
    own_retrieved: int = Field(
        description="Answers that searched and retrieved your site (a cited page counts)."
    )
    own_cited: int = Field(description="Answers that searched and cited your site.")


class FanoutOverviewWeek(BaseModel):
    week_start: date
    answers: int
    answers_with_fanout: int


class FanoutBucket(BaseModel):
    bucket: BucketLabel
    answers: int


class FanoutEngineRow(BaseModel):
    engine_code: EngineCode
    exposes_fanout: bool
    answers: int
    answers_with_fanout: int | None = Field(
        description="Null for a platform that does not show its searches: not exposed, not zero."
    )
    fanout_mean: float | None = Field(
        description="Mean queries per answer that issued one; null when the platform does not "
        "show its searches or no answer did."
    )


class FanoutAddedWord(BaseModel):
    word: str
    queries: int = Field(description="Different fan-out queries that add the word.")
    observations: int = Field(description="Answers that issued one of those queries.")


class FanoutBrandCount(BaseModel):
    entity_id: UUID
    name: str
    role: Literal["own", "competitor"]
    queries: int = Field(description="Different fan-out queries that name the brand.")


class FanoutOverview(BaseModel):
    meta: FanoutMeta
    totals: FanoutTotalsOut
    weeks: list[FanoutOverviewWeek]
    histogram: list[FanoutBucket] = Field(
        description="Answers by number of queries issued: always the six buckets, in order."
    )
    engines: list[FanoutEngineRow] = Field(
        description="Every platform a prompt is asked on, the ones that show searches first."
    )
    added_words: list[FanoutAddedWord] = Field(
        description="Words the queries add to their prompts, most queries first, at most "
        f"{ADDED_WORDS_MAX}."
    )
    brands: list[FanoutBrandCount] = Field(
        description=f"Brands the queries name, most queries first, at most {BRANDS_MAX}."
    )
    queries_scanned: int = Field(
        description="The fan-out queries `added_words` and `brands` were read from: the most "
        "issued ones, fewer than `totals.distinct_queries` when there are many."
    )
