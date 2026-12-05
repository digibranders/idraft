"""Bing organic SERP prices (Bing design, phase 2; docs/27-cost-model.md section 1).

Three rows for `serp/bing/organic`, a page of 10 results: the standard queue, the priority queue
and the live call. Bing has no asynchronous AI Overview and no poisoned-results pass, so there is
no per-task row. Inserted only where missing, so the migration can run on a database that has
them.

Revision ID: 0060
Revises: 0059
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from alembic import op
from sqlalchemy import text

revision: str = "0060"
down_revision: str | None = "0059"
branch_labels: str | tuple[str, ...] | None = None
depends_on: str | tuple[str, ...] | None = None

_ENDPOINT = "serp/bing/organic"
_URL = "https://dataforseo.com/pricing/serp/bing-organic-serp-api"
_PRICES = (
    (Decimal("0.0006"), '{"queue": "standard"}'),
    (Decimal("0.0012"), '{"queue": "priority"}'),
    (Decimal("0.002"), '{"queue": "live"}'),
)


def upgrade() -> None:
    bind = op.get_bind()
    for price, conditions in _PRICES:
        bind.execute(
            text(
                "INSERT INTO ops.provider_price_book (provider_code, endpoint, price_unit, "
                "unit_price_usd, conditions, valid_from, source_url, verified_at) "
                "SELECT 'dataforseo', :endpoint, 'page', :price, CAST(:conditions AS jsonb), "
                ":valid_from, :url, :verified "
                "WHERE NOT EXISTS (SELECT 1 FROM ops.provider_price_book "
                "WHERE provider_code = 'dataforseo' AND endpoint = :endpoint "
                "AND price_unit = 'page' AND conditions = CAST(:conditions AS jsonb))"
            ),
            {
                "endpoint": _ENDPOINT,
                "price": price,
                "conditions": conditions,
                # The Google rows' date: planning tests run on dates around "last Monday", and
                # a later date would leave a Bing check unpriced, so planned nothing.
                "valid_from": date(2026, 7, 1),
                "url": _URL,
                "verified": date(2026, 12, 5),
            },
        )


def downgrade() -> None:
    # Local development only.
    op.execute(
        "DELETE FROM ops.provider_price_book WHERE provider_code = 'dataforseo' "
        f"AND endpoint = '{_ENDPOINT}'"
    )
