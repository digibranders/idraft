"""GA4 all traffic: every channel per day, and the pages a project knows.

`fp.ga4_traffic_daily` holds the sessions, engaged sessions, key events and revenue GA4 reports,
summed to a day, a channel, a source and a medium. A row with `landing_url_id = 0` is of all
pages (the first report of the run); a row with a page is of a page `core.urls` knows (the second
report), with `source` and `medium` empty because that report does not have them. A day that may
still change (the property's current day) is `partial`. Totals are read from the
`landing_url_id = 0` rows only, never by adding pages. The table carries the workspace as
`fp.ai_referral_daily` does, and the grants are the same: the API reads, the worker reads,
inserts and deletes.

Revision ID: 0051
Revises: 0050
"""

from __future__ import annotations

from alembic import op

from idraft.db.ddl import grants, statements, tenant_isolation

revision: str = "0051"
down_revision: str | None = "0050"
branch_labels: str | tuple[str, ...] | None = None
depends_on: str | tuple[str, ...] | None = None

_TABLE = """
CREATE TABLE fp.ga4_traffic_daily (
    integration_id   uuid NOT NULL,
    metric_date      date NOT NULL,  -- the GA4 property's date
    channel_group    text NOT NULL,
    source           text NOT NULL,  -- empty on a page row
    medium           text NOT NULL,  -- empty on a page row
    landing_url_id   bigint NOT NULL DEFAULT 0,  -- 0 means all pages
    workspace_id     uuid NOT NULL,
    project_id       uuid NOT NULL,
    sessions         integer NOT NULL CHECK (sessions >= 0),
    engaged_sessions integer NOT NULL CHECK (engaged_sessions >= 0),
    key_events       numeric(14,2) NOT NULL,
    revenue          numeric(14,2) NOT NULL,  -- in the property's currency; a refund is negative
    data_state       text NOT NULL DEFAULT 'final' CHECK (data_state IN ('final','partial')),
    ingested_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (integration_id, metric_date, channel_group, source, medium, landing_url_id),
    CHECK (landing_url_id >= 0),
    FOREIGN KEY (project_id, workspace_id) REFERENCES core.projects(id, workspace_id)
        ON DELETE CASCADE,
    FOREIGN KEY (integration_id, workspace_id) REFERENCES fp.integrations(id, workspace_id)
        ON DELETE CASCADE
);

CREATE INDEX ga4_traffic_daily_project_date ON fp.ga4_traffic_daily (project_id, metric_date);
"""


def upgrade() -> None:
    for statement in statements(_TABLE):
        op.execute(statement)
    for statement in tenant_isolation("fp.ga4_traffic_daily"):
        op.execute(statement)
    for statement in grants("fp.ga4_traffic_daily", api="SELECT", worker="SELECT, INSERT, DELETE"):
        op.execute(statement)


def downgrade() -> None:
    # Local development only: what the table holds is lost.
    op.execute("DROP TABLE fp.ga4_traffic_daily")
