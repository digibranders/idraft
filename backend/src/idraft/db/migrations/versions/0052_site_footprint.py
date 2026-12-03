"""Site footprint (WP-78): a project's whole footprint in AI answers, from the LLM Mentions
dataset of DataForSEO.

`ai.footprint_reads` is one paid read of one brand of one project (the own site, a tracked
competitor or a site added on the page); one read may be under way per (project, brand). Its
totals, answers, monthly history and competitor counts are rows of their own, so every number
the page shows is counted from rows. `ai.footprint_brands` holds the sites added on the page, at
most 5 live per project: a trigger takes an advisory lock on the project and counts, so two
concurrent adds cannot make a sixth. `llm_mentions` joins the cost workloads and the budget
groups, and the two prices join the price book.

Revision ID: 0052
Revises: 0051
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from alembic import op
from sqlalchemy import text

from idraft.db.ddl import grants, statements, tenant_isolation

revision: str = "0052"
down_revision: str | None = "0051"
branch_labels: str | tuple[str, ...] | None = None
depends_on: str | tuple[str, ...] | None = None

_PLATFORMS = "('google','chat_gpt')"

_TABLES = f"""
CREATE TABLE ai.footprint_reads (
    id            uuid PRIMARY KEY DEFAULT uuidv7(),
    workspace_id  uuid NOT NULL,
    project_id    uuid NOT NULL,
    source        text NOT NULL DEFAULT 'dataforseo_llm_mentions'
                  CHECK (source IN ('dataforseo_llm_mentions')),
    trigger       text NOT NULL CHECK (trigger IN ('monthly','manual')),
    state         text NOT NULL DEFAULT 'queued'
                  CHECK (state IN ('queued','posted','done','failed')),
    site_domain   text NOT NULL CHECK (length(site_domain) BETWEEN 3 AND 255),
    location_code integer NOT NULL,
    language_code text NOT NULL CHECK (length(language_code) BETWEEN 2 AND 8),
    requested_by  uuid REFERENCES auth.users(id),
    estimate_usd  numeric(14,6) NOT NULL CHECK (estimate_usd >= 0),
    cost_usd      numeric(14,6) CHECK (cost_usd >= 0),
    failure_kind  text CHECK (length(failure_kind) <= 100),
    created_at    timestamptz NOT NULL DEFAULT now(),
    submitted_at  timestamptz,
    finished_at   timestamptz,
    CONSTRAINT footprint_reads_id_workspace_id_key UNIQUE (id, workspace_id),
    FOREIGN KEY (project_id, workspace_id) REFERENCES core.projects(id, workspace_id)
        ON DELETE CASCADE
);

-- One read under way per project and brand: a second click queues nothing and bills nothing.
CREATE UNIQUE INDEX footprint_reads_one_active ON ai.footprint_reads (project_id, site_domain)
    WHERE state IN ('queued','posted');

CREATE INDEX footprint_reads_latest ON ai.footprint_reads
    (project_id, site_domain, finished_at DESC, id DESC) WHERE state = 'done';

CREATE INDEX footprint_reads_working ON ai.footprint_reads (state, created_at)
    WHERE state IN ('queued','posted');

CREATE TABLE ai.footprint_totals (
    read_id           uuid NOT NULL,
    platform          text NOT NULL CHECK (platform IN {_PLATFORMS}),
    workspace_id      uuid NOT NULL,
    market_location   integer NOT NULL,
    market_language   text NOT NULL,
    answers_total     integer NOT NULL CHECK (answers_total >= 0),
    -- Modeled demand: never added across platforms (two algorithms).
    volume_total      bigint NOT NULL CHECK (volume_total >= 0),
    responses_in_market bigint CHECK (responses_in_market >= 0),
    domains_total     integer CHECK (domains_total >= 0),
    answers_stored    integer NOT NULL CHECK (answers_stored >= 0),
    PRIMARY KEY (read_id, platform),
    FOREIGN KEY (read_id, workspace_id) REFERENCES ai.footprint_reads(id, workspace_id)
        ON DELETE CASCADE
);

CREATE TABLE ai.footprint_answers (
    id               uuid PRIMARY KEY DEFAULT uuidv7(),
    read_id          uuid NOT NULL,
    workspace_id     uuid NOT NULL,
    platform         text NOT NULL CHECK (platform IN {_PLATFORMS}),
    provider_key     text NOT NULL CHECK (length(provider_key) BETWEEN 1 AND 128),
    question         text NOT NULL CHECK (length(question) BETWEEN 1 AND 2000),
    answer_excerpt   text NOT NULL DEFAULT '' CHECK (length(answer_excerpt) <= 4000),
    ai_search_volume integer NOT NULL DEFAULT 0 CHECK (ai_search_volume >= 0),
    first_seen       date,
    last_seen        date,
    sources          jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(sources) = 'array'),
    fan_out          jsonb CHECK (fan_out IS NULL OR jsonb_typeof(fan_out) = 'array'),
    CONSTRAINT footprint_answers_key UNIQUE (read_id, platform, provider_key),
    FOREIGN KEY (read_id, workspace_id) REFERENCES ai.footprint_reads(id, workspace_id)
        ON DELETE CASCADE
);

CREATE TABLE ai.footprint_history (
    read_id      uuid NOT NULL,
    platform     text NOT NULL CHECK (platform IN {_PLATFORMS}),
    year         smallint NOT NULL CHECK (year BETWEEN 2025 AND 2100),
    month        smallint NOT NULL CHECK (month BETWEEN 1 AND 12),
    workspace_id uuid NOT NULL,
    answers      integer NOT NULL CHECK (answers >= 0),
    volume       bigint NOT NULL CHECK (volume >= 0),
    PRIMARY KEY (read_id, platform, year, month),
    FOREIGN KEY (read_id, workspace_id) REFERENCES ai.footprint_reads(id, workspace_id)
        ON DELETE CASCADE
);

CREATE TABLE ai.footprint_competitors (
    read_id      uuid NOT NULL,
    platform     text NOT NULL CHECK (platform IN {_PLATFORMS}),
    domain       text NOT NULL CHECK (length(domain) BETWEEN 3 AND 255),
    workspace_id uuid NOT NULL,
    answers      integer NOT NULL CHECK (answers >= 0),
    volume       bigint NOT NULL CHECK (volume >= 0),
    PRIMARY KEY (read_id, platform, domain),
    FOREIGN KEY (read_id, workspace_id) REFERENCES ai.footprint_reads(id, workspace_id)
        ON DELETE CASCADE
);

CREATE TABLE ai.footprint_brands (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    workspace_id uuid NOT NULL,
    project_id   uuid NOT NULL,
    domain       text NOT NULL CHECK (length(domain) BETWEEN 3 AND 255),
    added_by     uuid REFERENCES auth.users(id),
    created_at   timestamptz NOT NULL DEFAULT now(),
    removed_at   timestamptz,
    CONSTRAINT footprint_brands_domain_key UNIQUE (project_id, domain),
    FOREIGN KEY (project_id, workspace_id) REFERENCES core.projects(id, workspace_id)
        ON DELETE CASCADE
);

CREATE FUNCTION ai.footprint_brands_limit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.removed_at IS NOT NULL THEN
        RETURN NEW;
    END IF;
    -- Serialises the adds of one project: the count below cannot race another add.
    PERFORM pg_advisory_xact_lock(hashtextextended('footprint_brands:' || NEW.project_id::text, 0));
    IF (SELECT count(*) FROM ai.footprint_brands
        WHERE project_id = NEW.project_id AND removed_at IS NULL AND id <> NEW.id) >= 5 THEN
        RAISE EXCEPTION 'a project holds at most 5 added brands' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$$;

-- A trigger function is not called by a role, so no role needs the right to execute it.
REVOKE ALL ON FUNCTION ai.footprint_brands_limit() FROM PUBLIC;

CREATE TRIGGER footprint_brands_limit BEFORE INSERT OR UPDATE OF removed_at
    ON ai.footprint_brands FOR EACH ROW EXECUTE FUNCTION ai.footprint_brands_limit();
"""

_TENANT_TABLES = (
    "ai.footprint_reads",
    "ai.footprint_totals",
    "ai.footprint_answers",
    "ai.footprint_history",
    "ai.footprint_competitors",
    "ai.footprint_brands",
)

_READ_CHILDREN = _TENANT_TABLES[1:5]

_OLD_COST_WORKLOADS = (
    "'seo_rank','ai_prompt','ai_mode_keyword','keyword_metrics','discovery',"
    "'ai_benchmark','gsc_sync','bing_sync','ga4_sync','cloudflare_sync',"
    "'ai_overview','extraction_llm','keyword_research','first_party','site_crawl'"
)
_OLD_BUDGET_GROUPS = (
    "'seo_rank','ai_prompt','keyword_research','ai_benchmark','extraction_llm','first_party',"
    "'site_crawl','all'"
)

# (endpoint, unit, price): the LLM Mentions price list, verified in the WP-78 spike
# (docs/spikes/2026-12-03-llm-mentions-contract.md).
_PRICES = (
    ("llm_mentions/request", "request", Decimal("0.1")),
    ("llm_mentions/row", "row", Decimal("0.001")),
)
_PRICING_URL = "https://dataforseo.com/pricing/ai-optimization/llm-mentions"


def _workload_checks(cost: str, groups: str) -> list[str]:
    return [
        "ALTER TABLE ops.provider_cost_events DROP CONSTRAINT provider_cost_events_workload_check",
        "ALTER TABLE ops.provider_cost_events ADD CONSTRAINT provider_cost_events_workload_check "
        f"CHECK (workload IN ({cost}))",
        "ALTER TABLE ops.budgets DROP CONSTRAINT budgets_workload_check",
        "ALTER TABLE ops.budgets ADD CONSTRAINT budgets_workload_check "
        f"CHECK (workload IN ({groups}))",
    ]


def upgrade() -> None:
    for statement in statements(_TABLES):
        op.execute(statement)
    for table in _TENANT_TABLES:
        for statement in tenant_isolation(table):
            op.execute(statement)
    script = [
        # The API queues a manual read and adds or removes brands; the worker does the rest.
        *grants("ai.footprint_reads", api="SELECT, INSERT", worker="SELECT, INSERT, UPDATE"),
        *grants("ai.footprint_brands", api="SELECT, INSERT, UPDATE", worker="SELECT"),
    ]
    for table in _READ_CHILDREN:
        script += grants(table, api="SELECT", worker="SELECT, INSERT, UPDATE, DELETE")
    script += _workload_checks(
        f"{_OLD_COST_WORKLOADS},'llm_mentions'", f"{_OLD_BUDGET_GROUPS},'llm_mentions'"
    )
    for statement in script:
        op.execute(statement)
    bind = op.get_bind()
    for endpoint, unit, price in _PRICES:
        bind.execute(
            text(
                "INSERT INTO ops.provider_price_book (provider_code, endpoint, price_unit, "
                "unit_price_usd, conditions, valid_from, source_url, verified_at) VALUES "
                "('dataforseo', :endpoint, :unit, :price, '{}', :valid_from, :url, :verified)"
            ),
            {
                "endpoint": endpoint,
                "unit": unit,
                "price": price,
                "valid_from": date(2026, 12, 3),
                "url": _PRICING_URL,
                "verified": date(2026, 12, 3),
            },
        )


def downgrade() -> None:
    # Local development only: what the tables hold is lost.
    op.execute(
        "DELETE FROM ops.provider_price_book WHERE provider_code = 'dataforseo' "
        "AND endpoint IN ('llm_mentions/request', 'llm_mentions/row')"
    )
    op.execute("DELETE FROM ops.provider_cost_events WHERE workload = 'llm_mentions'")
    op.execute("DELETE FROM ops.budgets WHERE workload = 'llm_mentions'")
    for statement in _workload_checks(_OLD_COST_WORKLOADS, _OLD_BUDGET_GROUPS):
        op.execute(statement)
    for table in reversed(_TENANT_TABLES):
        op.execute(f"DROP TABLE {table}")
    op.execute("DROP FUNCTION ai.footprint_brands_limit()")
