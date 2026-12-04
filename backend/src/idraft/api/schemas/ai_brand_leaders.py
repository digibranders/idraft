"""`GET .../ai/brands/leaders`: the brands the answers of a scope name or recommend most
(docs/ai-visibility/contracts/c9-brand-leaders.md)."""

from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

BrandMeasure = Literal["mentions", "recommendations"]
BrandKind = Literal["own", "competitor", "watch", "other"]


class BrandLeader(BaseModel):
    key: str = Field(description="`entity:<id>` for a tracked entity, `brand:<key>` for the rest.")
    name: str
    kind: BrandKind = Field(
        description="`own` and `competitor` are tracked; `other` is a name the answers present "
        "that no tracked entity claims."
    )
    entity_id: UUID | None = Field(description="The tracked entity; null for `other`.")
    count: int = Field(
        description="The valid answers that name the brand (`mentions`) or recommend it "
        "(`recommendations`)."
    )
    share: float = Field(description="`count` over `meta.total`, 0 to 1.")
    rank: int = Field(description="1 is the most; over every brand of the list, not the cut.")


class BrandLeadersCoverage(BaseModel):
    answers: int = Field(description="The valid answers of the scope.")
    read: int = Field(
        description="Of those, the answers an extractor that finds names no tracked entity "
        "claims (`mentions`, version 3) and judges every brand (`recommendations`, version 4) "
        "derived. Older answers count tracked brands only until `rederive-facts` has run."
    )


class BrandLeadersMeta(BaseModel):
    measure: BrandMeasure
    total: int = Field(description="What the shares are of: the counts of every brand.")
    ranked: int = Field(description="How many brands have a count before the cut to `limit`.")
    own: BrandLeader | None = Field(
        description="The own brand with its rank, also when it is outside `data`."
    )
    coverage: BrandLeadersCoverage


class BrandLeadersResponse(BaseModel):
    data: list[BrandLeader]
    meta: BrandLeadersMeta
