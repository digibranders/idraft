"""The brands that lead the answers of a scope: who is named most, who is recommended most.

Pure: the repository counts, this ranks. Two kinds of brand are merged into one list.

- Tracked entities (the own brand, competitors, watched brands) are counted from the entity
  mentions: the valid answers that name them, and the ones that recommend them.
- Every other brand is one the answers present and no tracked entity claims
  (`ai.observation_brands`, found by rules and so noisy). A found name counts only when it has
  support: a list rule found it, or at least `MIN_ANSWERS` answers over at least `MIN_PROMPTS`
  prompts name it. `HubSpot CRM` joins `HubSpot` when `HubSpot` is a supported name too.

The share is the brand's count over the counts of every brand in the list (the share of all brand
mentions, or of all recommendations), never over answers. The list is cut to `limit`; the own
brand always comes back as `own`, with its rank over the whole list, so a card can show it under
the ten when it is outside them.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Final, Literal
from uuid import UUID

Measure = Literal["mentions", "recommendations"]
Kind = Literal["own", "competitor", "watch", "other"]

# A found name with no list lead needs this much agreement before it is a brand.
MIN_ANSWERS: Final = 3
MIN_PROMPTS: Final = 2


@dataclass(frozen=True, slots=True)
class TrackedCount:
    entity_id: UUID
    name: str
    role: Literal["own", "competitor", "watch"]
    answers: int
    recommended: int


@dataclass(frozen=True, slots=True)
class FoundCount:
    brand_key: str
    name: str
    answers: int
    recommended: int
    prompts: int
    # A list rule found the name in at least one answer: the most precise rule.
    listed: bool


@dataclass(frozen=True, slots=True)
class Leader:
    key: str
    name: str
    kind: Kind
    entity_id: UUID | None
    count: int
    share: float
    rank: int


@dataclass(frozen=True, slots=True)
class Leaders:
    rows: list[Leader]
    own: Leader | None
    # What the shares are of: the counts of every brand in the list.
    total: int
    # How many brands the list holds before the cut.
    ranked: int


def _supported(found: FoundCount) -> bool:
    return found.listed or (found.answers >= MIN_ANSWERS and found.prompts >= MIN_PROMPTS)


def _merged(found: Sequence[FoundCount]) -> list[FoundCount]:
    """The supported names, a product joined to its brand: a key that is another supported key
    and a word more joins that key (the shortest one it starts with)."""
    kept = {item.brand_key: item for item in found if _supported(item)}
    heads = sorted(kept, key=len)
    result: dict[str, FoundCount] = {}
    for key in sorted(kept, key=len):
        item = kept[key]
        head = next((other for other in heads if key.startswith(f"{other} ")), None)
        target = key if head is None else head
        base = result.get(target)
        if base is None:
            result[target] = (
                item if head is None else _renamed(item, kept[head].brand_key, kept[head].name)
            )
            continue
        result[target] = FoundCount(
            brand_key=base.brand_key,
            name=base.name,
            answers=base.answers + item.answers,
            recommended=base.recommended + item.recommended,
            prompts=max(base.prompts, item.prompts),
            listed=base.listed or item.listed,
        )
    return list(result.values())


def _renamed(item: FoundCount, key: str, name: str) -> FoundCount:
    return FoundCount(key, name, item.answers, item.recommended, item.prompts, item.listed)


def _count(measure: Measure, answers: int, recommended: int) -> int:
    return answers if measure == "mentions" else recommended


def leaders(
    tracked: Sequence[TrackedCount],
    found: Sequence[FoundCount],
    *,
    measure: Measure,
    limit: int,
) -> Leaders:
    """The ranked brands of a scope, cut to `limit`, and the own brand with its rank."""
    entries: list[tuple[str, str, Kind, UUID | None, int]] = []
    own = [item for item in tracked if item.role == "own"]
    if own:
        total_own = sum(_count(measure, item.answers, item.recommended) for item in own)
        entries.append(
            (f"entity:{own[0].entity_id}", own[0].name, "own", own[0].entity_id, total_own)
        )
    for item in tracked:
        if item.role != "own":
            count = _count(measure, item.answers, item.recommended)
            entries.append(
                (f"entity:{item.entity_id}", item.name, item.role, item.entity_id, count)
            )
    for name in _merged(found):
        entries.append(
            (
                f"brand:{name.brand_key}",
                name.name,
                "other",
                None,
                _count(measure, name.answers, name.recommended),
            )
        )
    entries = [entry for entry in entries if entry[4] > 0 or entry[2] == "own"]
    entries.sort(key=lambda entry: (-entry[4], entry[1].casefold()))
    total = sum(entry[4] for entry in entries)
    ranked = [
        Leader(
            key=key,
            name=name,
            kind=kind,
            entity_id=entity_id,
            count=count,
            share=0.0 if total == 0 else count / total,
            rank=place,
        )
        for place, (key, name, kind, entity_id, count) in enumerate(entries, 1)
    ]
    return Leaders(
        rows=[row for row in ranked if row.count > 0][:limit],
        own=next((row for row in ranked if row.kind == "own"), None),
        total=total,
        ranked=sum(1 for row in ranked if row.count > 0),
    )
