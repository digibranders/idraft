"""Monthly collection by default, and Google AI Overview checks of their own (owner decision,
2026-12-05; docs/superpowers/specs/2026-12-05-monthly-collection-schedule-design.md).

`core.projects.collection_anchor_day` (1 to 28) is the one day of the month the rank schedule, the
metrics schedule and the site crawl run on. Every project gets one: the project-local date of its
earliest ingested rank check, else of its earliest tracked keyword, else of the project itself
(a website-only project), clamped to 28.

Every live `seo_rank` and `keyword_metrics` schedule becomes monthly on that day, from 00:00 for
nine hours, its next window recomputed. A project's `internal_links.schedule` becomes monthly
unless it is `off`. A project with the Google AI Overview engine on gets its own schedule, every
second day on the day grid of its AI answers (01:00 for eight hours), under the new task workload
`ai_overview`. `seo.tracked_keyword_state.aio_observed_at` says when the AI Overview columns were
last written, since a rank check no longer does.

Revision ID: 0060
Revises: 0059
"""

from __future__ import annotations

from alembic import op

revision: str = "0060"
down_revision: str | None = "0059"
branch_labels: str | tuple[str, ...] | None = None
depends_on: str | tuple[str, ...] | None = None

_OLD_WORKLOADS = (
    "'seo_rank','ai_prompt','ai_mode_keyword','keyword_metrics','discovery',"
    "'ai_benchmark','gsc_sync','bing_sync','ga4_sync','cloudflare_sync'"
)
_NEW_WORKLOADS = f"{_OLD_WORKLOADS},'ai_overview'"
_WORKLOAD_TABLES = ("ops.schedules", "ops.collection_runs", "ops.collection_tasks")


def _workload_checks(workloads: str, *, validate: bool) -> list[str]:
    script: list[str] = []
    for table in _WORKLOAD_TABLES:
        name = f"{table.split('.')[1]}_workload_check"
        script.append(f"ALTER TABLE {table} DROP CONSTRAINT {name}")
        script.append(
            f"ALTER TABLE {table} ADD CONSTRAINT {name} CHECK (workload IN ({workloads})) NOT VALID"
        )
        if validate:
            script.append(f"ALTER TABLE {table} VALIDATE CONSTRAINT {name}")
    return script


_SCHEMA = (
    "ALTER TABLE core.projects ADD COLUMN collection_anchor_day smallint",
    "ALTER TABLE core.projects ADD CONSTRAINT projects_collection_anchor_day_check "
    "CHECK (collection_anchor_day BETWEEN 1 AND 28) NOT VALID",
    "ALTER TABLE core.projects VALIDATE CONSTRAINT projects_collection_anchor_day_check",
    "ALTER TABLE seo.tracked_keyword_state ADD COLUMN aio_observed_at timestamptz",
    "GRANT UPDATE (aio_observed_at) ON seo.tracked_keyword_state TO app_worker",
    # The worker writes imports and sets the day with the first keyword: this column only.
    "GRANT UPDATE (collection_anchor_day) ON core.projects TO app_worker",
)

# What the AI Overview columns say was read when the last rank check wrote them.
_BACKFILL_AIO_TIME = """
UPDATE seo.tracked_keyword_state
SET aio_observed_at = last_observed_at
WHERE aio_state IS NOT NULL AND aio_observed_at IS NULL
"""

# The anchor of every project (a live one or not: it is cheap and keeps the column whole).
_ANCHORS = """
UPDATE core.projects project
SET collection_anchor_day = LEAST(28, EXTRACT(day FROM first.at AT TIME ZONE project.timezone)::int)
FROM (
    SELECT p.id, p.workspace_id,
           COALESCE(
               (SELECT min(r.window_start)
                FROM ops.collection_tasks t
                JOIN ops.collection_runs r ON r.id = t.run_id AND r.workspace_id = t.workspace_id
                WHERE t.workspace_id = p.workspace_id AND t.project_id = p.id
                  AND t.workload = 'seo_rank' AND t.status = 'ingested'
                  AND t.provider_endpoint <> 'serp/google/organic/live'),
               (SELECT min(k.created_at) FROM seo.tracked_keywords k
                WHERE k.workspace_id = p.workspace_id AND k.project_id = p.id),
               p.created_at
           ) AS at
    FROM core.projects p
) first
WHERE project.id = first.id AND project.workspace_id = first.workspace_id
"""

# The first anchor-day midnight in the project's zone that is still ahead.
_NEXT_ANCHOR = """
(CASE
    WHEN ((date_trunc('month', (now() AT TIME ZONE s.timezone))::date
           + (p.collection_anchor_day - 1))::timestamp AT TIME ZONE s.timezone) > now()
    THEN date_trunc('month', (now() AT TIME ZONE s.timezone))::date + (p.collection_anchor_day - 1)
    ELSE (date_trunc('month', (now() AT TIME ZONE s.timezone)) + interval '1 month')::date
         + (p.collection_anchor_day - 1)
END)::timestamp AT TIME ZONE s.timezone
"""

_MONTHLY_SCHEDULES = f"""
UPDATE ops.schedules s
SET cadence = 'monthly', weekday = NULL, anchor_date = NULL,
    month_day = p.collection_anchor_day,
    window_start_local = TIME '00:00', window_hours = 9,
    name = CASE WHEN s.workload = 'seo_rank' THEN 'Monthly rank checks' ELSE s.name END,
    next_run_at = {_NEXT_ANCHOR}
FROM core.projects p
WHERE p.id = s.project_id AND p.workspace_id = s.workspace_id
  AND s.workload IN ('seo_rank', 'keyword_metrics') AND s.deleted_at IS NULL
"""

_CRAWL_MONTHLY = """
UPDATE core.projects
SET settings = settings || jsonb_build_object(
        'internal_links',
        COALESCE(settings -> 'internal_links', '{}'::jsonb) || '{"schedule": "monthly"}'::jsonb)
WHERE deleted_at IS NULL AND settings -> 'internal_links' ->> 'schedule' IS DISTINCT FROM 'off'
"""

# The anchor date is the one of the project's AI answers when it has them, so both checks fall on
# the same days; the first window is the first 01:00 on that grid that is still ahead.
_AIO_SCHEDULES = """
INSERT INTO ops.schedules (workspace_id, project_id, workload, name, cadence, anchor_date,
                           timezone, window_start_local, window_hours, provider_mode, selector,
                           next_run_at)
SELECT g.workspace_id, g.project_id, 'ai_overview', 'Google AI Overview checks',
       'every_two_days', g.anchor, g.timezone, TIME '01:00', 8, 'standard_queue',
       '{"all": true}'::jsonb,
       (CASE WHEN ((g.first + TIME '01:00') AT TIME ZONE g.timezone) > now()
             THEN g.first ELSE g.first + 2 END + TIME '01:00') AT TIME ZONE g.timezone
FROM (
    SELECT e.workspace_id, e.project_id, p.timezone, a.anchor,
           (now() AT TIME ZONE p.timezone)::date
           + ((((now() AT TIME ZONE p.timezone)::date - a.anchor) % 2 + 2) % 2) AS first
    FROM ai.project_engines e
    JOIN core.projects p ON p.id = e.project_id AND p.workspace_id = e.workspace_id
    CROSS JOIN LATERAL (
        SELECT COALESCE(
            (SELECT s.anchor_date FROM ops.schedules s
             WHERE s.workspace_id = e.workspace_id AND s.project_id = e.project_id
               AND s.workload = 'ai_prompt' AND s.cadence = 'every_two_days'
               AND s.deleted_at IS NULL
             ORDER BY s.created_at LIMIT 1),
            (now() AT TIME ZONE p.timezone)::date) AS anchor
    ) a
    WHERE e.engine_code = 'google_ai_overview' AND e.is_enabled
      AND p.deleted_at IS NULL AND p.status = 'active'
      AND NOT EXISTS (
          SELECT 1 FROM ops.schedules x
          WHERE x.workspace_id = e.workspace_id AND x.project_id = e.project_id
            AND x.workload = 'ai_overview' AND x.deleted_at IS NULL)
) g
"""

_DAILY_RANK = """
UPDATE ops.schedules s
SET cadence = 'daily', month_day = NULL, window_start_local = TIME '02:00', window_hours = 6,
    name = 'Daily rank checks',
    next_run_at = CASE WHEN ((now() AT TIME ZONE s.timezone)::date + TIME '02:00')
                            AT TIME ZONE s.timezone > now()
                       THEN ((now() AT TIME ZONE s.timezone)::date + TIME '02:00')
                            AT TIME ZONE s.timezone
                       ELSE ((now() AT TIME ZONE s.timezone)::date + 1 + TIME '02:00')
                            AT TIME ZONE s.timezone END
WHERE s.workload = 'seo_rank' AND s.cadence = 'monthly' AND s.deleted_at IS NULL
"""

_METRICS_20TH = """
UPDATE ops.schedules s
SET month_day = 20, window_start_local = TIME '03:00', window_hours = 2,
    next_run_at = (CASE
        WHEN ((date_trunc('month', (now() AT TIME ZONE s.timezone))::date + 19 + TIME '03:00')
              AT TIME ZONE s.timezone) > now()
        THEN date_trunc('month', (now() AT TIME ZONE s.timezone))::date + 19
        ELSE (date_trunc('month', (now() AT TIME ZONE s.timezone)) + interval '1 month')::date + 19
    END + TIME '03:00') AT TIME ZONE s.timezone
WHERE s.workload = 'keyword_metrics' AND s.cadence = 'monthly' AND s.deleted_at IS NULL
"""

# shortcut: what the setting was before is not kept, so a project that chose monthly itself goes
# back to the old default (weekly) too; local development only.
_CRAWL_DEFAULT = """
UPDATE core.projects SET settings = settings #- '{internal_links,schedule}'
WHERE settings -> 'internal_links' ->> 'schedule' = 'monthly'
"""


def upgrade() -> None:
    for statement in _SCHEMA:
        op.execute(statement)
    for statement in _workload_checks(_NEW_WORKLOADS, validate=True):
        op.execute(statement)
    for statement in (
        _BACKFILL_AIO_TIME,
        _ANCHORS,
        _MONTHLY_SCHEDULES,
        _CRAWL_MONTHLY,
        _AIO_SCHEDULES,
    ):
        op.execute(statement)


def downgrade() -> None:
    # Local development only: the AI Overview schedules are deleted (soft, runs name them) and
    # what a person had changed in a rank or metrics schedule is not brought back. The old
    # workload checks are added without checking rows already written for `ai_overview`.
    op.execute(
        "UPDATE ops.schedules SET deleted_at = now(), is_active = false "
        "WHERE workload = 'ai_overview' AND deleted_at IS NULL"
    )
    for statement in (_DAILY_RANK, _METRICS_20TH, _CRAWL_DEFAULT):
        op.execute(statement)
    for statement in _workload_checks(_OLD_WORKLOADS, validate=False):
        op.execute(statement)
    op.execute("ALTER TABLE seo.tracked_keyword_state DROP COLUMN aio_observed_at")
    op.execute("ALTER TABLE core.projects DROP CONSTRAINT projects_collection_anchor_day_check")
    op.execute("ALTER TABLE core.projects DROP COLUMN collection_anchor_day")
