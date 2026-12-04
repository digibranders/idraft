"""The Share of voice card of a stored layout becomes Top mentioned brands.

The card type `ai.share_of_voice` of the AI visibility page was renamed `ai.top_mentioned_brands`
(2026-12-04): it now ranks every brand the answers mention, not only the tracked ones, and has no
`rows` or `engine` option. A stored layout (a person's or a team default) that holds the old card
would lose it when the page reads the layout, because an unknown card type is dropped. This keeps
the card in its place, with its id and width renamed to match, and without options.

Only the `cards` list changes. The headline number `ai.share_of_voice` is a metric of the `numbers`
list and keeps its name. A document that already holds the new card is left alone.

Revision ID: 0056
Revises: 0055
"""

from __future__ import annotations

from alembic import op

revision: str = "0056"
down_revision: str | None = "0055"
branch_labels: str | tuple[str, ...] | None = None
depends_on: str | tuple[str, ...] | None = None

_RENAME = """
UPDATE core.layouts
SET document = jsonb_set(
    document,
    '{cards}',
    (
        SELECT jsonb_agg(
            CASE
                WHEN card ->> 'type' = 'ai.share_of_voice'
                THEN jsonb_strip_nulls(jsonb_build_object(
                    'id', 'top-mentioned-brands',
                    'type', 'ai.top_mentioned_brands',
                    'width', card -> 'width'
                ))
                ELSE card
            END
            ORDER BY position
        )
        FROM jsonb_array_elements(document -> 'cards') WITH ORDINALITY AS item(card, position)
    )
)
WHERE screen = 'ai_overview'
  AND jsonb_typeof(document -> 'cards') = 'array'
  AND document -> 'cards' @> '[{"type": "ai.share_of_voice"}]'
  AND NOT document -> 'cards' @> '[{"type": "ai.top_mentioned_brands"}]'
"""

_RESTORE = """
UPDATE core.layouts
SET document = jsonb_set(
    document,
    '{cards}',
    (
        SELECT jsonb_agg(
            CASE
                WHEN card ->> 'type' = 'ai.top_mentioned_brands'
                THEN jsonb_strip_nulls(jsonb_build_object(
                    'id', 'share-of-voice',
                    'type', 'ai.share_of_voice',
                    'width', card -> 'width'
                ))
                ELSE card
            END
            ORDER BY position
        )
        FROM jsonb_array_elements(document -> 'cards') WITH ORDINALITY AS item(card, position)
    )
)
WHERE screen = 'ai_overview'
  AND jsonb_typeof(document -> 'cards') = 'array'
  AND document -> 'cards' @> '[{"type": "ai.top_mentioned_brands"}]'
"""


def upgrade() -> None:
    op.execute(_RENAME)


def downgrade() -> None:
    op.execute(_RESTORE)
