"""The pages an answer's search retrieved, cited or not (fan-out queries page, plan task 1).

`ai.retrieval_results` holds, for each answer, the web pages the engine's search returned, in the
provider's order, with whether the answer also cited the page and the role of its domain at ingest
(as `ai.citations` does). It is partitioned and written like `ai.citations`: the worker inserts,
nothing is updated or deleted by the runtime roles. The provider does not tie a page to the search
that found it, so there is no fan-out sequence column.

Revision ID: 0059
Revises: 0057
"""

from __future__ import annotations

from alembic import op

from idraft.db.ddl import grants, statements, tenant_isolation

revision: str = "0059"
down_revision: str | None = "0057"
branch_labels: str | tuple[str, ...] | None = None
depends_on: str | tuple[str, ...] | None = None

_TABLES = """
CREATE TABLE ai.retrieval_results (
    observation_id bigint NOT NULL,
    observed_at    timestamptz NOT NULL,
    result_index   smallint NOT NULL CHECK (result_index >= 1),
    workspace_id   uuid NOT NULL,
    project_id     uuid NOT NULL,
    engine_code    text NOT NULL,
    url_id         bigint NOT NULL,
    domain_id      integer NOT NULL,
    title          text,
    was_cited      boolean NOT NULL,
    domain_role    text NOT NULL CHECK (domain_role IN ('own','competitor','third_party')),
    role_entity_id uuid,
    PRIMARY KEY (observation_id, observed_at, result_index),
    FOREIGN KEY (observation_id, observed_at, workspace_id)
        REFERENCES ai.observations (id, observed_at, workspace_id) ON DELETE CASCADE
) PARTITION BY RANGE (observed_at);

CREATE INDEX retrieval_results_project_domain_observed
    ON ai.retrieval_results (project_id, domain_id, observed_at);

CREATE INDEX retrieval_results_url_observed ON ai.retrieval_results (url_id, observed_at);

INSERT INTO ops.partitioned_tables (parent) VALUES ('ai.retrieval_results');

SELECT ops.maintain_partitions();
"""


def upgrade() -> None:
    for statement in statements(_TABLES):
        op.execute(statement)
    for statement in tenant_isolation("ai.retrieval_results"):
        op.execute(statement)
    for statement in grants("ai.retrieval_results", api="SELECT", worker="SELECT, INSERT"):
        op.execute(statement)


def downgrade() -> None:
    # Local development only: what the table holds is lost.
    op.execute("DELETE FROM ops.partitioned_tables WHERE parent = 'ai.retrieval_results'::regclass")
    op.execute("DROP TABLE ai.retrieval_results")
