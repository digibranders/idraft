"""Brand names no tracked entity claims, per answer (market share of voice, plan 1).

`ai.observation_brands` holds, for each answer and derivation, the brand names the answer presents
that no tracked entity matched (docs/13 stage 8, V1 text rules). It is partitioned and written like
`ai.entity_mentions`: the worker inserts, nothing is updated or deleted by the runtime roles, and a
newer derivation leaves the old rows as history with `is_current` false.

Revision ID: 0053
Revises: 0052
"""

from __future__ import annotations

from alembic import op

from idraft.db.ddl import grants, statements, tenant_isolation

revision: str = "0053"
down_revision: str | None = "0052"
branch_labels: str | tuple[str, ...] | None = None
depends_on: str | tuple[str, ...] | None = None

_TABLES = """
CREATE TABLE ai.observation_brands (
    observation_id    bigint NOT NULL,
    observed_at       timestamptz NOT NULL,
    brand_key         text NOT NULL CHECK (length(brand_key) BETWEEN 2 AND 60),
    derivation_id     integer NOT NULL,
    workspace_id      uuid NOT NULL,
    project_id        uuid NOT NULL,
    engine_code       text NOT NULL,
    display_name      text NOT NULL CHECK (length(display_name) BETWEEN 2 AND 80),
    mention_count     smallint NOT NULL CHECK (mention_count >= 1),
    first_char_offset integer NOT NULL CHECK (first_char_offset >= 0),
    rule              text NOT NULL CHECK (rule IN ('list_lead','proper_noun')),
    is_current        boolean NOT NULL DEFAULT true,
    PRIMARY KEY (observation_id, observed_at, brand_key, derivation_id),
    FOREIGN KEY (observation_id, observed_at, workspace_id)
        REFERENCES ai.observations (id, observed_at, workspace_id) ON DELETE CASCADE,
    FOREIGN KEY (derivation_id, workspace_id) REFERENCES ai.derivations (id, workspace_id)
) PARTITION BY RANGE (observed_at);

CREATE INDEX observation_brands_project_brand_observed
    ON ai.observation_brands (project_id, brand_key, observed_at) WHERE is_current;

INSERT INTO ops.partitioned_tables (parent) VALUES ('ai.observation_brands');

SELECT ops.maintain_partitions();
"""


def upgrade() -> None:
    for statement in statements(_TABLES):
        op.execute(statement)
    for statement in tenant_isolation("ai.observation_brands"):
        op.execute(statement)
    for statement in grants("ai.observation_brands", api="SELECT", worker="SELECT, INSERT"):
        op.execute(statement)


def downgrade() -> None:
    # Local development only: what the table holds is lost.
    op.execute(
        "DELETE FROM ops.partitioned_tables WHERE parent = 'ai.observation_brands'::regclass"
    )
    op.execute("DROP TABLE ai.observation_brands")
