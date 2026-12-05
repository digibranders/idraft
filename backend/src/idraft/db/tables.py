"""Table metadata the application builds its statements from.

Migrations are the source of truth and are written as SQL. This module restates the columns so
queries are composed and typed instead of written as strings. tests/db/test_tables.py compares it
with the migrated schema: column names, types, nullability, primary keys, unique constraints,
foreign keys, and which columns have a database default.

Columns with a database default are marked `FetchedValue()`: inserts leave them out and the
database fills them in. Default expressions, indexes and CHECK constraints are not restated here.
A table is declared when the application first reads or writes it.
"""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    CHAR,
    BigInteger,
    Boolean,
    Column,
    Date,
    DateTime,
    FetchedValue,
    Float,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    LargeBinary,
    MetaData,
    Numeric,
    PrimaryKeyConstraint,
    SmallInteger,
    Table,
    Text,
    Time,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.dialects.postgresql import ARRAY, CITEXT, INET, INT4RANGE, JSONB

metadata = MetaData()


def _id() -> Column[UUID]:
    return Column("id", Uuid, primary_key=True, server_default=FetchedValue())


def _created_at() -> Column[datetime]:
    return Column(
        "created_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()
    )


users = Table(
    "users",
    metadata,
    _id(),
    Column("email", CITEXT, nullable=False),
    Column("name", Text, nullable=False),
    Column("image", Text),
    Column("password_hash", Text, nullable=False),
    Column("email_verified_at", DateTime(timezone=True)),
    Column("is_platform_operator", Boolean, nullable=False, server_default=FetchedValue()),
    Column("disabled_at", DateTime(timezone=True)),
    _created_at(),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    UniqueConstraint("email", name="users_email_key"),
    schema="auth",
)

workspaces = Table(
    "workspaces",
    metadata,
    _id(),
    Column("name", Text, nullable=False),
    Column("slug", CITEXT, nullable=False),
    Column("logo", Text),
    Column("metadata", Text),
    Column("plan_code", Text, nullable=False, server_default=FetchedValue()),
    Column("timezone", Text, nullable=False, server_default=FetchedValue()),
    Column("status", Text, nullable=False, server_default=FetchedValue()),
    Column("purge_after", DateTime(timezone=True)),
    _created_at(),
    UniqueConstraint("slug", name="workspaces_slug_key"),
    schema="auth",
)

memberships = Table(
    "memberships",
    metadata,
    _id(),
    Column("workspace_id", Uuid, ForeignKey(workspaces.c.id, ondelete="CASCADE"), nullable=False),
    Column("user_id", Uuid, ForeignKey(users.c.id, ondelete="CASCADE"), nullable=False),
    Column("role", Text, nullable=False),
    Column("project_ids", ARRAY(Uuid)),
    _created_at(),
    UniqueConstraint("workspace_id", "user_id", name="memberships_workspace_id_user_id_key"),
    schema="auth",
)

sessions = Table(
    "sessions",
    metadata,
    _id(),
    Column("token_hash", LargeBinary, nullable=False),
    Column("user_id", Uuid, ForeignKey(users.c.id, ondelete="CASCADE"), nullable=False),
    Column("state", Text, nullable=False, server_default=FetchedValue()),
    Column("fresh_until", DateTime(timezone=True)),
    Column("idle_expires_at", DateTime(timezone=True), nullable=False),
    Column("absolute_expires_at", DateTime(timezone=True), nullable=False),
    Column("revoked_at", DateTime(timezone=True)),
    Column("ip", INET),
    Column("user_agent", Text),
    _created_at(),
    Column("last_seen_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    UniqueConstraint("token_hash", name="sessions_token_hash_key"),
    schema="auth",
)

verification_tokens = Table(
    "verification_tokens",
    metadata,
    _id(),
    Column("user_id", Uuid, ForeignKey(users.c.id, ondelete="CASCADE"), nullable=False),
    Column("purpose", Text, nullable=False),
    Column("token_hash", LargeBinary, nullable=False),
    Column("expires_at", DateTime(timezone=True), nullable=False),
    Column("consumed_at", DateTime(timezone=True)),
    _created_at(),
    UniqueConstraint("token_hash", name="verification_tokens_token_hash_key"),
    schema="auth",
)

totp_secrets = Table(
    "totp_secrets",
    metadata,
    Column("user_id", Uuid, ForeignKey(users.c.id, ondelete="CASCADE"), primary_key=True),
    Column("secret_encrypted", LargeBinary, nullable=False),
    Column("confirmed_at", DateTime(timezone=True)),
    Column("last_used_step", BigInteger),
    Column("recovery_code_hashes", ARRAY(Text), nullable=False, server_default=FetchedValue()),
    _created_at(),
    schema="auth",
)

invitations = Table(
    "invitations",
    metadata,
    _id(),
    Column("workspace_id", Uuid, ForeignKey(workspaces.c.id, ondelete="CASCADE"), nullable=False),
    Column("email", CITEXT, nullable=False),
    Column("role", Text, nullable=False),
    Column("project_ids", ARRAY(Uuid)),
    Column("token_hash", LargeBinary, nullable=False),
    Column("status", Text, nullable=False, server_default=FetchedValue()),
    Column("invited_by", Uuid, ForeignKey(users.c.id), nullable=False),
    Column("expires_at", DateTime(timezone=True), nullable=False),
    Column("responded_at", DateTime(timezone=True)),
    _created_at(),
    UniqueConstraint("token_hash", name="invitations_token_hash_key"),
    schema="auth",
)

# Global dictionaries (docs/04-data-model.md sections 5.1 and 5.2): no workspace, no row-level
# security, never listed by a route except the registries.
providers = Table(
    "providers",
    metadata,
    Column("code", Text, primary_key=True),
    Column("label", Text, nullable=False),
    Column("kind", Text, nullable=False),
    schema="ops",
)

domain_categories = Table(
    "domain_categories",
    metadata,
    Column("code", Text, primary_key=True),
    Column("label", Text, nullable=False),
    Column("description", Text, nullable=False),
    schema="core",
)

domains = Table(
    "domains",
    metadata,
    Column("id", Integer, primary_key=True, server_default=FetchedValue()),
    Column("host", Text, nullable=False),
    Column("registrable_domain", Text, nullable=False),
    Column("public_suffix", Text, nullable=False),
    Column("is_ip", Boolean, nullable=False, server_default=FetchedValue()),
    Column("default_category", Text, ForeignKey(domain_categories.c.code)),
    Column("category_source", Text),
    Column("category_version", SmallInteger),
    Column("first_seen_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    UniqueConstraint("host", name="domains_host_key"),
    schema="core",
)

locations = Table(
    "locations",
    metadata,
    Column("id", Integer, primary_key=True, autoincrement=False),
    Column("name", Text, nullable=False),
    Column("country_iso", CHAR(2), nullable=False),
    Column("location_type", Text, nullable=False),
    Column("parent_id", Integer, ForeignKey("core.locations.id")),
    Column("is_active", Boolean, nullable=False, server_default=FetchedValue()),
    schema="core",
)

provider_location_map = Table(
    "provider_location_map",
    metadata,
    Column("provider_code", Text, ForeignKey(providers.c.code), primary_key=True),
    Column("location_id", Integer, ForeignKey(locations.c.id), primary_key=True),
    Column("provider_value", Text, nullable=False),
    Column("supports", ARRAY(Text), nullable=False),
    schema="core",
)

projects = Table(
    "projects",
    metadata,
    _id(),
    Column("workspace_id", Uuid, ForeignKey(workspaces.c.id, ondelete="RESTRICT"), nullable=False),
    Column("name", Text, nullable=False),
    Column("slug", CITEXT, nullable=False),
    Column("primary_domain_id", Integer, ForeignKey(domains.c.id)),
    Column("default_location_id", Integer, ForeignKey(locations.c.id)),
    Column("default_language_code", Text),
    Column("timezone", Text, nullable=False, server_default=FetchedValue()),
    # The day of the month (1 to 28) rank checks, keyword metrics and the site crawl run on.
    Column("collection_anchor_day", SmallInteger),
    Column("deep_check_weekday", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("status", Text, nullable=False, server_default=FetchedValue()),
    Column("settings", JSONB, nullable=False, server_default=FetchedValue()),
    Column("data_version", BigInteger, nullable=False, server_default=FetchedValue()),
    Column("entity_config_version", Integer, nullable=False, server_default=FetchedValue()),
    Column("created_by", Uuid, ForeignKey(users.c.id)),
    _created_at(),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    Column("deleted_at", DateTime(timezone=True)),
    UniqueConstraint("workspace_id", "slug", name="projects_workspace_id_slug_key"),
    # What tenant tables refer to, so a row can never point into another workspace.
    UniqueConstraint("id", "workspace_id", name="projects_id_workspace_id_key"),
    schema="core",
)

workspace_quotas = Table(
    "workspace_quotas",
    metadata,
    Column("workspace_id", Uuid, ForeignKey(workspaces.c.id, ondelete="CASCADE"), primary_key=True),
    Column("max_projects", Integer, nullable=False, server_default=FetchedValue()),
    Column("max_tracked_keywords", Integer, nullable=False, server_default=FetchedValue()),
    Column("max_active_prompts", Integer, nullable=False, server_default=FetchedValue()),
    Column("max_ai_observations_per_month", Integer, nullable=False, server_default=FetchedValue()),
    Column("max_serp_checks_per_month", Integer, nullable=False, server_default=FetchedValue()),
    Column("max_note_file_bytes", BigInteger, nullable=False, server_default=FetchedValue()),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    schema="core",
)

audit_logs = Table(
    "audit_logs",
    metadata,
    Column("id", BigInteger, primary_key=True, server_default=FetchedValue()),
    Column("occurred_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    Column("workspace_id", Uuid),
    Column("actor_type", Text, nullable=False),
    Column("actor_id", Text, nullable=False),
    Column("action", Text, nullable=False),
    Column("target_type", Text, nullable=False),
    Column("target_id", Text, nullable=False),
    # Python None is stored as SQL NULL, not as the JSON value null: "nothing before" is no value.
    Column("before", JSONB(none_as_null=True)),
    Column("after", JSONB(none_as_null=True)),
    Column("ip", INET),
    Column("user_agent", Text),
    Column("request_id", Text),
    schema="ops",
)

budgets = Table(
    "budgets",
    metadata,
    _id(),
    Column("workspace_id", Uuid, ForeignKey(workspaces.c.id, ondelete="CASCADE"), nullable=False),
    # NULL: the budget covers the whole workspace.
    Column("project_id", Uuid, ForeignKey(projects.c.id, ondelete="CASCADE")),
    Column("workload", Text),
    Column("period", Text, nullable=False, server_default=FetchedValue()),
    Column("limit_usd", Numeric(14, 2), nullable=False),
    Column("soft_limit_pct", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("action_on_hard", Text, nullable=False, server_default=FetchedValue()),
    _created_at(),
    UniqueConstraint(
        "workspace_id",
        "project_id",
        "workload",
        "period",
        name="budgets_workspace_id_project_id_workload_period_key",
        postgresql_nulls_not_distinct=True,
    ),
    schema="ops",
)

schedules = Table(
    "schedules",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("workload", Text, nullable=False),
    Column("name", Text, nullable=False),
    Column("cadence", Text, nullable=False),
    Column("cron_expr", Text),
    Column("timezone", Text, nullable=False),
    Column("window_start_local", Time, nullable=False, server_default=FetchedValue()),
    Column("window_hours", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("weekday", SmallInteger),
    Column("month_day", SmallInteger),
    # Every second day only: a day the schedule has a window on (`every_two_days`).
    Column("anchor_date", Date),
    Column("priority", Text, nullable=False, server_default=FetchedValue()),
    Column("provider_mode", Text, nullable=False, server_default=FetchedValue()),
    Column("selector", JSONB, nullable=False, server_default=FetchedValue()),
    Column("is_active", Boolean, nullable=False, server_default=FetchedValue()),
    Column("next_run_at", DateTime(timezone=True), nullable=False),
    Column("last_run_id", Uuid),
    _created_at(),
    # A deleted schedule keeps its row, so its runs keep naming it.
    Column("deleted_at", DateTime(timezone=True)),
    UniqueConstraint("id", "workspace_id", name="schedules_id_workspace_id_key"),
    UniqueConstraint(
        "id", "project_id", "workspace_id", name="schedules_id_project_id_workspace_id_key"
    ),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"],
        [projects.c.id, projects.c.workspace_id],
        name="schedules_project_id_workspace_id_fkey",
        ondelete="CASCADE",
    ),
    schema="ops",
)

collection_runs = Table(
    "collection_runs",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("schedule_id", Uuid),
    Column("workload", Text, nullable=False),
    Column("window_start", DateTime(timezone=True), nullable=False),
    Column("window_end", DateTime(timezone=True), nullable=False),
    Column("trigger", Text, nullable=False),
    Column("status", Text, nullable=False),
    Column("status_reason", Text),
    Column("blocked_by_budget_id", Uuid, ForeignKey(budgets.c.id, ondelete="SET NULL")),
    Column("created_by_type", Text),
    Column("created_by_id", Text),
    Column("origin_request_id", Text),
    Column("tasks_total", Integer, nullable=False, server_default=FetchedValue()),
    Column("tasks_succeeded", Integer, nullable=False, server_default=FetchedValue()),
    Column("tasks_failed", Integer, nullable=False, server_default=FetchedValue()),
    Column("estimated_cost_usd", Numeric(14, 4)),
    Column("actual_cost_usd", Numeric(14, 4)),
    Column("config_snapshot", JSONB, nullable=False),
    _created_at(),
    Column("completed_at", DateTime(timezone=True)),
    ForeignKeyConstraint(
        ["schedule_id", "workspace_id"],
        [schedules.c.id, schedules.c.workspace_id],
        name="collection_runs_schedule_id_workspace_id_fkey",
    ),
    schema="ops",
)

# Partitioned by `created_at`, which is therefore part of the key: a task is named by both.
collection_tasks = Table(
    "collection_tasks",
    metadata,
    Column("id", BigInteger, primary_key=True, server_default=FetchedValue()),
    Column(
        "created_at",
        DateTime(timezone=True),
        primary_key=True,
        nullable=False,
        server_default=FetchedValue(),
    ),
    Column("run_id", Uuid, nullable=False),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("workload", Text, nullable=False),
    Column("subject_type", Text, nullable=False),
    Column("subject_id", Text, nullable=False),
    Column("engine_code", Text),
    Column("location_id", Integer),
    Column("replicate_index", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("idempotency_key", LargeBinary, nullable=False),
    Column("request_fingerprint", LargeBinary, nullable=False),
    Column("provider_code", Text, nullable=False),
    Column("provider_endpoint", Text, nullable=False),
    Column("provider_task_id", Text),
    Column("scheduled_for", DateTime(timezone=True), nullable=False),
    Column("status", Text, nullable=False),
    Column("dispatched_at", DateTime(timezone=True)),
    Column("attempts", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("next_attempt_at", DateTime(timezone=True)),
    Column("submitted_at", DateTime(timezone=True)),
    Column("ready_at", DateTime(timezone=True)),
    Column("completed_at", DateTime(timezone=True)),
    Column("raw_payload_id", BigInteger),
    Column("ready_source", Text),
    Column("result_meta", JSONB(none_as_null=True)),
    Column("cost_usd", Numeric(14, 6)),
    Column("last_error_code", Text),
    Column("last_error_message", Text),
    UniqueConstraint(
        "idempotency_key", "created_at", name="collection_tasks_idempotency_key_created_at_key"
    ),
    schema="ops",
)

provider_cost_events = Table(
    "provider_cost_events",
    metadata,
    Column("id", BigInteger, primary_key=True, server_default=FetchedValue()),
    Column("occurred_at", DateTime(timezone=True), primary_key=True, nullable=False),
    # NULL: platform overhead, such as a balance check.
    Column("workspace_id", Uuid),
    Column("project_id", Uuid),
    Column("provider_code", Text, nullable=False),
    Column("endpoint", Text, nullable=False),
    Column("workload", Text, nullable=False),
    Column("channel", Text, nullable=False),
    Column("run_id", Uuid),
    Column("task_id", BigInteger),
    Column("subject_type", Text),
    Column("subject_id", Text),
    Column("engine_code", Text),
    Column("request_count", Integer, nullable=False, server_default=FetchedValue()),
    Column("units", Numeric(14, 4)),
    Column("price_unit", Text),
    Column("cost_usd", Numeric(14, 6), nullable=False),
    Column("cost_source", Text, nullable=False),
    Column("billing_period", Date, nullable=False),
    schema="ops",
)

# Verified prices, for estimates only; actual costs come from the provider.
provider_price_book = Table(
    "provider_price_book",
    metadata,
    _id(),
    Column("provider_code", Text, ForeignKey(providers.c.code), nullable=False),
    Column("endpoint", Text, nullable=False),
    Column("price_unit", Text, nullable=False),
    Column("unit_price_usd", Numeric(14, 8), nullable=False),
    Column("conditions", JSONB, nullable=False, server_default=FetchedValue()),
    Column("valid_from", Date, nullable=False),
    Column("valid_to", Date),
    Column("source_url", Text, nullable=False),
    Column("verified_at", Date, nullable=False),
    schema="ops",
)

# Cost events per day, rolled up hourly (docs/27-cost-model.md section 10.1).
cost_daily = Table(
    "cost_daily",
    metadata,
    Column("cost_date", Date, primary_key=True),
    Column("workspace_id", Uuid, primary_key=True),
    Column("project_id", Uuid, primary_key=True),
    Column("provider_code", Text, primary_key=True),
    Column("endpoint", Text, primary_key=True),
    Column("workload", Text, primary_key=True),
    Column("engine_code", Text, primary_key=True, server_default=FetchedValue()),
    Column("request_count", BigInteger, nullable=False),
    Column("cost_usd", Numeric(14, 6), nullable=False),
    Column("subjects", Integer, nullable=False),
    schema="ops",
)

raw_payloads = Table(
    "raw_payloads",
    metadata,
    Column("id", BigInteger, primary_key=True, server_default=FetchedValue()),
    Column("storage", Text, nullable=False),
    Column("object_key", Text),
    Column("inline_body", LargeBinary),
    Column("sha256", LargeBinary, nullable=False),
    Column("bytes_raw", Integer, nullable=False),
    Column("bytes_stored", Integer, nullable=False),
    Column("compression", Text, nullable=False),
    Column("content_type", Text, nullable=False),
    Column("provider_code", Text, nullable=False),
    Column("provider_endpoint", Text, nullable=False),
    Column("provider_schema_hint", Text),
    Column("fetched_at", DateTime(timezone=True), nullable=False),
    Column("retention_class", Text, nullable=False),
    Column("expires_at", DateTime(timezone=True)),
    UniqueConstraint("retention_class", "sha256", name="raw_payloads_retention_class_sha256_key"),
    schema="ops",
)

# Entities (docs/04-data-model.md section 6). Each refers to its parents through
# (id, workspace_id), so no row can point into another workspace.
entities = Table(
    "entities",
    metadata,
    _id(),
    Column("workspace_id", Uuid, ForeignKey(workspaces.c.id, ondelete="CASCADE"), nullable=False),
    Column("entity_type", Text, nullable=False),
    Column("canonical_name", Text, nullable=False),
    Column("parent_entity_id", Uuid),
    Column("description", Text),
    Column("is_ambiguous", Boolean, nullable=False, server_default=FetchedValue()),
    Column("disambiguation_hints", ARRAY(Text), nullable=False, server_default=FetchedValue()),
    _created_at(),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    UniqueConstraint("id", "workspace_id", name="entities_id_workspace_id_key"),
    ForeignKeyConstraint(
        ["parent_entity_id", "workspace_id"], ["core.entities.id", "core.entities.workspace_id"]
    ),
    schema="core",
)

entity_aliases = Table(
    "entity_aliases",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("entity_id", Uuid, nullable=False),
    Column("alias", Text, nullable=False),
    Column("match_mode", Text, nullable=False, server_default=FetchedValue()),
    Column("case_sensitive", Boolean, nullable=False, server_default=FetchedValue()),
    Column("language_code", Text),
    Column("is_negative", Boolean, nullable=False, server_default=FetchedValue()),
    Column("requires_context", Boolean, nullable=False, server_default=FetchedValue()),
    Column("created_by", Uuid, ForeignKey(users.c.id, ondelete="SET NULL")),
    _created_at(),
    UniqueConstraint(
        "entity_id",
        "alias",
        "match_mode",
        "is_negative",
        name="entity_aliases_entity_id_alias_match_mode_is_negative_key",
    ),
    ForeignKeyConstraint(
        ["entity_id", "workspace_id"],
        [entities.c.id, entities.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="core",
)

entity_domains = Table(
    "entity_domains",
    metadata,
    _id(),
    Column("entity_id", Uuid, nullable=False),
    Column("workspace_id", Uuid, nullable=False),
    Column("domain_id", Integer, ForeignKey(domains.c.id), nullable=False),
    Column("match_scope", Text, nullable=False, server_default=FetchedValue()),
    Column("path_prefix", Text),
    UniqueConstraint(
        "entity_id",
        "domain_id",
        "match_scope",
        "path_prefix",
        name="entity_domains_entity_id_domain_id_match_scope_path_prefix_key",
        postgresql_nulls_not_distinct=True,
    ),
    ForeignKeyConstraint(
        ["entity_id", "workspace_id"],
        [entities.c.id, entities.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="core",
)

project_entities = Table(
    "project_entities",
    metadata,
    Column("project_id", Uuid, primary_key=True),
    Column("entity_id", Uuid, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("role", Text, nullable=False),
    Column("is_primary", Boolean, nullable=False, server_default=FetchedValue()),
    Column("track_seo", Boolean, nullable=False, server_default=FetchedValue()),
    Column("track_ai", Boolean, nullable=False, server_default=FetchedValue()),
    Column("color_index", SmallInteger),
    Column("added_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    Column("removed_at", DateTime(timezone=True)),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"],
        [projects.c.id, projects.c.workspace_id],
        ondelete="CASCADE",
    ),
    # No cascade: a role keeps the entity it names alive.
    ForeignKeyConstraint(["entity_id", "workspace_id"], [entities.c.id, entities.c.workspace_id]),
    schema="core",
)

# A view, read with the reader's rights: the base tables' policies apply to it.
project_domain_roles = Table(
    "project_domain_roles",
    MetaData(),
    Column("project_id", Uuid),
    Column("workspace_id", Uuid),
    Column("entity_id", Uuid),
    Column("role", Text),
    Column("domain_id", Integer),
    Column("match_scope", Text),
    Column("path_prefix", Text),
    schema="core",
)

# Taxonomy (docs/04-data-model.md section 5.3).
taxonomy_vocabularies = Table(
    "taxonomy_vocabularies",
    metadata,
    _id(),
    Column("workspace_id", Uuid, ForeignKey(workspaces.c.id, ondelete="CASCADE"), nullable=False),
    Column("project_id", Uuid),
    Column("kind", Text, nullable=False),
    Column("name", Text, nullable=False),
    Column("is_hierarchical", Boolean, nullable=False, server_default=FetchedValue()),
    Column("is_single_valued", Boolean, nullable=False, server_default=FetchedValue()),
    # Names are unique without case through the index taxonomy_vocabularies_scope_kind_name.
    UniqueConstraint("id", "workspace_id", name="taxonomy_vocabularies_id_workspace_id_key"),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"],
        [projects.c.id, projects.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="core",
)

# Who sees which cards and numbers on a screen (docs/04-data-model.md section 11.6a). A row with
# no `owner_user_id` is the workspace's team default; row security keeps personal rows private.
layouts = Table(
    "layouts",
    metadata,
    _id(),
    Column("workspace_id", Uuid, ForeignKey(workspaces.c.id, ondelete="CASCADE"), nullable=False),
    Column("owner_user_id", Uuid),
    Column("screen", Text, nullable=False),
    Column("document", JSONB, nullable=False),
    Column("schema_version", Integer, nullable=False),
    Column("updated_by", Uuid, ForeignKey(users.c.id), nullable=False),
    _created_at(),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    ForeignKeyConstraint(
        ["workspace_id", "owner_user_id"],
        [memberships.c.workspace_id, memberships.c.user_id],
        ondelete="CASCADE",
    ),
    schema="core",
)

taxonomy_terms = Table(
    "taxonomy_terms",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("vocabulary_id", Uuid, nullable=False),
    Column("parent_id", Uuid),
    Column("name", Text, nullable=False),
    Column("slug", CITEXT, nullable=False),
    Column("path", Text, nullable=False),
    Column("source", Text, nullable=False, server_default=FetchedValue()),
    Column("description", Text),
    _created_at(),
    UniqueConstraint(
        "vocabulary_id",
        "parent_id",
        "slug",
        name="taxonomy_terms_vocabulary_id_parent_id_slug_key",
        postgresql_nulls_not_distinct=True,
    ),
    UniqueConstraint("id", "workspace_id", name="taxonomy_terms_id_workspace_id_key"),
    UniqueConstraint("id", "vocabulary_id", name="taxonomy_terms_id_vocabulary_id_key"),
    ForeignKeyConstraint(
        ["vocabulary_id", "workspace_id"],
        [taxonomy_vocabularies.c.id, taxonomy_vocabularies.c.workspace_id],
        ondelete="CASCADE",
    ),
    # A parent is in the same vocabulary, so in the same workspace too.
    ForeignKeyConstraint(
        ["parent_id", "vocabulary_id"],
        ["core.taxonomy_terms.id", "core.taxonomy_terms.vocabulary_id"],
        ondelete="CASCADE",
    ),
    schema="core",
)

# A global dictionary of canonical URLs (docs/04-data-model.md section 5.1).
urls = Table(
    "urls",
    metadata,
    Column("id", BigInteger, primary_key=True, server_default=FetchedValue()),
    Column("url_hash", LargeBinary, nullable=False),
    Column("canonical_url", Text, nullable=False),
    Column("domain_id", Integer, ForeignKey(domains.c.id), nullable=False),
    Column("path", Text, nullable=False),
    Column("first_seen_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    Column("canonicalizer_version", SmallInteger, nullable=False),
    UniqueConstraint("url_hash", name="urls_url_hash_key"),
    schema="core",
)

# Keywords (docs/04-data-model.md sections 7.1 and 7.2). Each refers to its parents through
# keys that carry the workspace, so no row can point into another workspace.
keywords = Table(
    "keywords",
    metadata,
    _id(),
    Column("workspace_id", Uuid, ForeignKey(workspaces.c.id, ondelete="CASCADE"), nullable=False),
    Column("text", Text, nullable=False),
    Column("normalized_text", Text, nullable=False),
    Column("language_code", Text, nullable=False),
    _created_at(),
    UniqueConstraint(
        "workspace_id",
        "normalized_text",
        "language_code",
        name="keywords_workspace_id_normalized_text_language_code_key",
    ),
    UniqueConstraint("id", "workspace_id", name="keywords_id_workspace_id_key"),
    UniqueConstraint(
        "id", "workspace_id", "language_code", name="keywords_id_workspace_id_language_code_key"
    ),
    schema="seo",
)

tracked_keywords = Table(
    "tracked_keywords",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("keyword_id", Uuid, nullable=False),
    Column("search_engine", Text, nullable=False, server_default=FetchedValue()),
    Column("location_id", Integer, ForeignKey(locations.c.id), nullable=False),
    Column("language_code", Text, nullable=False),
    Column("device", Text, nullable=False),
    Column("os", Text),
    Column("config_version", Integer, nullable=False, server_default=FetchedValue()),
    Column("depth_profile", Text, nullable=False, server_default=FetchedValue()),
    Column("target_url_id", BigInteger, ForeignKey(urls.c.id)),
    Column("intent", Text, nullable=False, server_default=FetchedValue()),
    Column("intent_source", Text),
    Column("funnel_stage", Text, nullable=False, server_default=FetchedValue()),
    Column("priority", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("business_value", Numeric(12, 2)),
    Column("frequency", Text, nullable=False, server_default=FetchedValue()),
    Column("schedule_id", Uuid),
    Column("source", Text, nullable=False, server_default=FetchedValue()),
    Column("is_active", Boolean, nullable=False, server_default=FetchedValue()),
    Column("created_by", Uuid, ForeignKey(users.c.id)),
    _created_at(),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    Column("deleted_at", DateTime(timezone=True)),
    UniqueConstraint(
        "project_id",
        "keyword_id",
        "search_engine",
        "location_id",
        "language_code",
        "device",
        name="tracked_keyword_identity",
    ),
    UniqueConstraint("id", "workspace_id", name="tracked_keywords_id_workspace_id_key"),
    UniqueConstraint(
        "id", "project_id", "workspace_id", name="tracked_keywords_id_project_id_workspace_id_key"
    ),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"],
        [projects.c.id, projects.c.workspace_id],
        ondelete="CASCADE",
    ),
    ForeignKeyConstraint(
        ["keyword_id", "workspace_id", "language_code"],
        [keywords.c.id, keywords.c.workspace_id, keywords.c.language_code],
    ),
    # A schedule of the same project.
    ForeignKeyConstraint(
        ["schedule_id", "project_id", "workspace_id"],
        [schedules.c.id, schedules.c.project_id, schedules.c.workspace_id],
    ),
    schema="seo",
)

tracked_keyword_config_history = Table(
    "tracked_keyword_config_history",
    metadata,
    Column("tracked_keyword_id", Uuid, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("config_version", Integer, primary_key=True),
    Column("depth_profile", Text, nullable=False),
    Column("target_url_id", BigInteger, ForeignKey(urls.c.id)),
    Column("valid_from", DateTime(timezone=True), nullable=False),
    Column("valid_to", DateTime(timezone=True)),
    Column("changed_by", Uuid, ForeignKey(users.c.id)),
    Column("change_reason", Text),
    ForeignKeyConstraint(
        ["tracked_keyword_id", "workspace_id"],
        [tracked_keywords.c.id, tracked_keywords.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="seo",
)

keyword_groups = Table(
    "keyword_groups",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("parent_id", Uuid),
    Column("name", Text, nullable=False),
    Column("path", Text, nullable=False),
    _created_at(),
    UniqueConstraint("id", "workspace_id", name="keyword_groups_id_workspace_id_key"),
    UniqueConstraint(
        "id", "project_id", "workspace_id", name="keyword_groups_id_project_id_workspace_id_key"
    ),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"],
        [projects.c.id, projects.c.workspace_id],
        ondelete="CASCADE",
    ),
    # A parent is in the same project, so in the same workspace too.
    ForeignKeyConstraint(
        ["parent_id", "project_id", "workspace_id"],
        [
            "seo.keyword_groups.id",
            "seo.keyword_groups.project_id",
            "seo.keyword_groups.workspace_id",
        ],
        ondelete="CASCADE",
    ),
    schema="seo",
)

keyword_group_members = Table(
    "keyword_group_members",
    metadata,
    Column("group_id", Uuid, primary_key=True),
    Column("tracked_keyword_id", Uuid, primary_key=True),
    Column("project_id", Uuid, nullable=False),
    Column("workspace_id", Uuid, nullable=False),
    ForeignKeyConstraint(
        ["group_id", "project_id", "workspace_id"],
        [keyword_groups.c.id, keyword_groups.c.project_id, keyword_groups.c.workspace_id],
        ondelete="CASCADE",
    ),
    ForeignKeyConstraint(
        ["tracked_keyword_id", "project_id", "workspace_id"],
        [tracked_keywords.c.id, tracked_keywords.c.project_id, tracked_keywords.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="seo",
)

tracked_keyword_terms = Table(
    "tracked_keyword_terms",
    metadata,
    Column("tracked_keyword_id", Uuid, primary_key=True),
    Column("term_id", Uuid, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("assigned_by", Text, nullable=False, server_default=FetchedValue()),
    ForeignKeyConstraint(
        ["tracked_keyword_id", "workspace_id"],
        [tracked_keywords.c.id, tracked_keywords.c.workspace_id],
        ondelete="CASCADE",
    ),
    ForeignKeyConstraint(
        ["term_id", "workspace_id"],
        [taxonomy_terms.c.id, taxonomy_terms.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="seo",
)

tracked_keyword_competitors = Table(
    "tracked_keyword_competitors",
    metadata,
    Column("tracked_keyword_id", Uuid, primary_key=True),
    Column("entity_id", Uuid, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("mode", Text, nullable=False),
    ForeignKeyConstraint(
        ["tracked_keyword_id", "workspace_id"],
        [tracked_keywords.c.id, tracked_keywords.c.workspace_id],
        ondelete="CASCADE",
    ),
    ForeignKeyConstraint(
        ["entity_id", "workspace_id"],
        [entities.c.id, entities.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="seo",
)

keyword_metric_snapshots = Table(
    "keyword_metric_snapshots",
    metadata,
    Column("id", BigInteger, primary_key=True, server_default=FetchedValue()),
    Column("workspace_id", Uuid, nullable=False),
    Column("keyword_id", Uuid, nullable=False),
    Column("location_id", Integer, ForeignKey(locations.c.id), nullable=False),
    Column("language_code", Text, nullable=False),
    Column("source", Text, nullable=False),
    Column("fetched_at", DateTime(timezone=True), nullable=False),
    Column("data_month", Date),
    Column("search_volume", Integer),
    Column("monthly_searches", JSONB, nullable=False, server_default=FetchedValue()),
    Column("cpc_usd", Numeric(10, 4)),
    Column("competition", Numeric(5, 4)),
    Column("competition_level", Text),
    Column("keyword_difficulty", SmallInteger),
    Column("intent_main", Text),
    Column("intent_detail", JSONB),
    Column("serp_item_types", ARRAY(Text)),
    Column("raw_payload_id", BigInteger),
    Column("task_id", BigInteger),
    Column("cost_event_id", BigInteger),
    Column("is_material_change", Boolean, nullable=False),
    # One snapshot per task, so ingesting a task twice writes one row.
    UniqueConstraint("task_id", name="keyword_metric_snapshots_one_per_task"),
    UniqueConstraint("id", "workspace_id", name="keyword_metric_snapshots_id_workspace_id_key"),
    UniqueConstraint(
        "id",
        "workspace_id",
        "keyword_id",
        "location_id",
        "language_code",
        "source",
        name="keyword_metric_snapshots_current_key",
    ),
    ForeignKeyConstraint(
        ["keyword_id", "workspace_id", "language_code"],
        [keywords.c.id, keywords.c.workspace_id, keywords.c.language_code],
        ondelete="CASCADE",
    ),
    schema="seo",
)

keyword_metrics_current = Table(
    "keyword_metrics_current",
    metadata,
    Column("keyword_id", Uuid, primary_key=True),
    Column("location_id", Integer, primary_key=True),
    Column("language_code", Text, primary_key=True),
    Column("source", Text, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("snapshot_id", BigInteger, nullable=False),
    Column("search_volume", Integer),
    Column("cpc_usd", Numeric(10, 4)),
    Column("keyword_difficulty", SmallInteger),
    Column("intent_main", Text),
    Column("fetched_at", DateTime(timezone=True), nullable=False),
    ForeignKeyConstraint(
        ["keyword_id", "workspace_id", "language_code"],
        [keywords.c.id, keywords.c.workspace_id, keywords.c.language_code],
        ondelete="CASCADE",
    ),
    ForeignKeyConstraint(
        ["snapshot_id", "workspace_id", "keyword_id", "location_id", "language_code", "source"],
        [
            keyword_metric_snapshots.c.id,
            keyword_metric_snapshots.c.workspace_id,
            keyword_metric_snapshots.c.keyword_id,
            keyword_metric_snapshots.c.location_id,
            keyword_metric_snapshots.c.language_code,
            keyword_metric_snapshots.c.source,
        ],
        ondelete="CASCADE",
    ),
    schema="seo",
)

keyword_imports = Table(
    "keyword_imports",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("source", Text, nullable=False),
    Column("original_filename", Text),
    Column("upload_object_key", Text),
    Column("status", Text, nullable=False),
    Column("column_mapping", JSONB, nullable=False, server_default=FetchedValue()),
    Column("defaults", JSONB, nullable=False, server_default=FetchedValue()),
    Column("counts", JSONB, nullable=False, server_default=FetchedValue()),
    Column("duplicate_action", Text),
    Column("error_code", Text),
    Column("created_by", Uuid, ForeignKey(users.c.id), nullable=False),
    _created_at(),
    Column("expires_at", DateTime(timezone=True), nullable=False),
    Column("finished_at", DateTime(timezone=True)),
    UniqueConstraint("id", "workspace_id", name="keyword_imports_id_workspace_id_key"),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"],
        [projects.c.id, projects.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="seo",
)

keyword_import_rows = Table(
    "keyword_import_rows",
    metadata,
    Column("import_id", Uuid, primary_key=True),
    Column("row_no", Integer, primary_key=True),
    Column("part", SmallInteger, primary_key=True, server_default=FetchedValue()),
    Column("workspace_id", Uuid, nullable=False),
    Column("raw", JSONB, nullable=False),
    Column("keyword_text", Text),
    Column("normalized_text", Text),
    Column("language_code", Text),
    Column("device", Text),
    Column("location_id", Integer),
    Column("outcome", Text, nullable=False),
    Column("reason_code", Text),
    Column("reason", Text),
    Column("existing_tracked_keyword_id", Uuid),
    Column("action", Text, nullable=False),
    Column("result", Text),
    Column("tracked_keyword_id", Uuid),
    Column("write_error_code", Text),
    ForeignKeyConstraint(
        ["import_id", "workspace_id"],
        [keyword_imports.c.id, keyword_imports.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="seo",
)

serp_feature_types = Table(
    "serp_feature_types",
    metadata,
    Column("code", Text, primary_key=True),
    Column("label", Text, nullable=False),
    Column("ownable", Boolean, nullable=False),
    Column("tracked_by_default", Boolean, nullable=False, server_default=FetchedValue()),
    schema="seo",
)

# Rank collection (migration 0013). The observation tables are partitioned by month on
# `observed_at` (`occurred_at` for events): the partition key is part of every primary key.
serp_snapshots = Table(
    "serp_snapshots",
    metadata,
    Column("id", BigInteger, primary_key=True, server_default=FetchedValue()),
    Column("observed_at", DateTime(timezone=True), primary_key=True),
    Column("observed_date", Date, nullable=False),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("tracked_keyword_id", Uuid, nullable=False),
    Column("config_version", Integer, nullable=False),
    Column("collection_task_id", BigInteger),
    Column("observation_class", Text, nullable=False, server_default=FetchedValue()),
    Column("provider_code", Text, nullable=False),
    Column("provider_endpoint", Text, nullable=False),
    Column("provider_task_id", Text),
    Column("se_domain", Text),
    Column("location_id", Integer, nullable=False),
    Column("language_code", Text, nullable=False),
    Column("device", Text, nullable=False),
    Column("os", Text),
    Column("depth_requested", SmallInteger, nullable=False),
    Column("depth_returned", SmallInteger, nullable=False),
    Column("se_results_count", BigInteger),
    Column("item_types", ARRAY(Text), nullable=False),
    Column("organic_url_ids", ARRAY(BigInteger), nullable=False),
    Column("organic_domain_ids", ARRAY(Integer), nullable=False),
    Column("organic_abs_positions", ARRAY(SmallInteger), nullable=False),
    Column("has_ai_overview", Boolean, nullable=False),
    Column("ai_overview_state", Text),
    Column("has_ai_mode_link", Boolean),
    Column("raw_payload_id", BigInteger, ForeignKey(raw_payloads.c.id), nullable=False),
    Column("parser_version", SmallInteger, nullable=False),
    Column("canonicalizer_version", SmallInteger, nullable=False),
    Column("cost_usd", Numeric(14, 6)),
    Column("served_from_cache", Boolean, nullable=False, server_default=FetchedValue()),
    Column("extras", JSONB),
    Column("superseded_by", BigInteger),
    UniqueConstraint(
        "id",
        "observed_at",
        "workspace_id",
        "project_id",
        "tracked_keyword_id",
        name="serp_snapshots_identity_key",
    ),
    UniqueConstraint(
        "collection_task_id",
        "observed_at",
        name="serp_snapshots_collection_task_id_observed_at_key",
    ),
    ForeignKeyConstraint(
        ["tracked_keyword_id", "project_id", "workspace_id"],
        [tracked_keywords.c.id, tracked_keywords.c.project_id, tracked_keywords.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="seo",
)

serp_features = Table(
    "serp_features",
    metadata,
    Column("id", BigInteger, primary_key=True, server_default=FetchedValue()),
    Column("observed_at", DateTime(timezone=True), primary_key=True),
    Column("serp_snapshot_id", BigInteger, nullable=False),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("tracked_keyword_id", Uuid, nullable=False),
    Column("feature_type", Text, ForeignKey(serp_feature_types.c.code), nullable=False),
    Column("ordinal", SmallInteger, nullable=False),
    Column("rank_absolute", SmallInteger),
    Column("source_url_ids", ARRAY(BigInteger), nullable=False, server_default=FetchedValue()),
    Column("source_domain_ids", ARRAY(Integer), nullable=False, server_default=FetchedValue()),
    Column("owned_by_project", Boolean, nullable=False),
    Column("owned_position", SmallInteger),
    Column("competitor_entity_ids", ARRAY(Uuid), nullable=False, server_default=FetchedValue()),
    Column("payload", JSONB),
    Column("parser_version", SmallInteger, nullable=False),
    ForeignKeyConstraint(
        ["serp_snapshot_id", "observed_at", "workspace_id", "project_id", "tracked_keyword_id"],
        [
            serp_snapshots.c.id,
            serp_snapshots.c.observed_at,
            serp_snapshots.c.workspace_id,
            serp_snapshots.c.project_id,
            serp_snapshots.c.tracked_keyword_id,
        ],
        ondelete="CASCADE",
    ),
    schema="seo",
)

domain_rank_observations = Table(
    "domain_rank_observations",
    metadata,
    Column("serp_snapshot_id", BigInteger, nullable=False),
    Column("observed_at", DateTime(timezone=True), nullable=False),
    Column("observed_date", Date, nullable=False),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("tracked_keyword_id", Uuid, nullable=False),
    Column("entity_id", Uuid, nullable=False),
    Column("role", Text, nullable=False),
    Column("organic_rank", SmallInteger),
    Column("absolute_rank", SmallInteger),
    Column("ranking_url_id", BigInteger),
    Column("ranking_title", Text),
    Column("ranking_snippet", Text),
    Column("all_organic_ranks", ARRAY(SmallInteger), nullable=False, server_default=FetchedValue()),
    Column("all_url_ids", ARRAY(BigInteger), nullable=False, server_default=FetchedValue()),
    Column("result_count", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("owned_feature_types", ARRAY(Text), nullable=False, server_default=FetchedValue()),
    Column("cited_in_ai_overview", Boolean),
    Column("ai_overview_citation_position", SmallInteger),
    Column("depth_requested", SmallInteger, nullable=False),
    Column("is_valid", Boolean, nullable=False, server_default=FetchedValue()),
    PrimaryKeyConstraint("tracked_keyword_id", "entity_id", "observed_at", "serp_snapshot_id"),
    ForeignKeyConstraint(
        ["serp_snapshot_id", "observed_at", "workspace_id", "project_id", "tracked_keyword_id"],
        [
            serp_snapshots.c.id,
            serp_snapshots.c.observed_at,
            serp_snapshots.c.workspace_id,
            serp_snapshots.c.project_id,
            serp_snapshots.c.tracked_keyword_id,
        ],
        ondelete="CASCADE",
    ),
    schema="seo",
)

tracked_keyword_state = Table(
    "tracked_keyword_state",
    metadata,
    Column("tracked_keyword_id", Uuid, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("last_snapshot_id", BigInteger),
    Column("last_observed_at", DateTime(timezone=True)),
    Column("current_rank", SmallInteger),
    Column("current_absolute_rank", SmallInteger),
    Column("current_url_id", BigInteger),
    Column("previous_rank", SmallInteger),
    Column("previous_observed_at", DateTime(timezone=True)),
    Column("previous_depth_requested", SmallInteger),
    Column("rank_change", SmallInteger),
    Column("best_rank", SmallInteger),
    Column("best_rank_at", DateTime(timezone=True)),
    Column("worst_rank", SmallInteger),
    Column("first_ranked_at", DateTime(timezone=True)),
    Column("feature_types_present", ARRAY(Text), nullable=False, server_default=FetchedValue()),
    Column("owned_feature_types", ARRAY(Text), nullable=False, server_default=FetchedValue()),
    Column("has_ai_overview", Boolean),
    Column("cited_in_ai_overview", Boolean),
    Column("aio_state", Text),
    Column("aio_citation_position", SmallInteger),
    Column("aio_observation_id", BigInteger),
    # When the AI Overview columns were last written: by an AI Overview check, not a rank check.
    Column("aio_observed_at", DateTime(timezone=True)),
    Column("current_depth_requested", SmallInteger),
    Column("target_url_match", Boolean),
    Column("url_changed_at", DateTime(timezone=True)),
    Column("consecutive_failures", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("consecutive_beyond", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("last_ranked_rank", SmallInteger),
    Column("is_stale", Boolean, nullable=False, server_default=FetchedValue()),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    ForeignKeyConstraint(
        ["tracked_keyword_id", "project_id", "workspace_id"],
        [tracked_keywords.c.id, tracked_keywords.c.project_id, tracked_keywords.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="seo",
)

serp_current_results = Table(
    "serp_current_results",
    metadata,
    Column("tracked_keyword_id", Uuid, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("organic_rank", SmallInteger, primary_key=True),
    Column("serp_snapshot_id", BigInteger, nullable=False),
    Column("absolute_rank", SmallInteger),
    Column("url_id", BigInteger, ForeignKey(urls.c.id), nullable=False),
    Column("domain_id", Integer, ForeignKey(domains.c.id), nullable=False),
    Column("title", Text),
    Column("snippet", Text),
    ForeignKeyConstraint(
        ["tracked_keyword_id", "project_id", "workspace_id"],
        [tracked_keywords.c.id, tracked_keywords.c.project_id, tracked_keywords.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="seo",
)

rank_events = Table(
    "rank_events",
    metadata,
    Column("id", BigInteger, primary_key=True, server_default=FetchedValue()),
    Column("occurred_at", DateTime(timezone=True), primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("tracked_keyword_id", Uuid, nullable=False),
    Column("entity_id", Uuid, nullable=False),
    Column("event_type", Text, nullable=False),
    Column("from_rank", SmallInteger),
    Column("to_rank", SmallInteger),
    Column("from_url_id", BigInteger),
    Column("to_url_id", BigInteger),
    Column("other_entity_id", Uuid),
    # The feature type of a `feature_gained` or `feature_lost` event, else null.
    Column("feature_type", Text),
    Column("serp_snapshot_id", BigInteger, nullable=False),
    ForeignKeyConstraint(
        ["tracked_keyword_id", "project_id", "workspace_id"],
        [tracked_keywords.c.id, tracked_keywords.c.project_id, tracked_keywords.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="seo",
)

# Envelope-encrypted credentials (docs/24-security.md section 5.2). A workspace of NULL is a
# platform secret, which no workspace transaction can see.
secrets = Table(
    "secrets",
    metadata,
    _id(),
    Column("workspace_id", Uuid, ForeignKey(workspaces.c.id, ondelete="CASCADE")),
    Column("kind", Text, nullable=False),
    Column("ciphertext", LargeBinary, nullable=False),
    Column("dek_wrapped", LargeBinary, nullable=False),
    Column("kek_version", SmallInteger, nullable=False),
    Column("fingerprint", Text, nullable=False),
    _created_at(),
    Column("rotated_at", DateTime(timezone=True)),
    Column("expires_at", DateTime(timezone=True)),
    UniqueConstraint("workspace_id", "id", name="secrets_workspace_id_id_key"),
    schema="ops",
)

# One credential grant, for example one Google login (docs/18 section 3.1).
connections = Table(
    "connections",
    metadata,
    _id(),
    Column("workspace_id", Uuid, ForeignKey(workspaces.c.id, ondelete="CASCADE"), nullable=False),
    Column("product", Text, nullable=False),
    Column("auth_method", Text, nullable=False),
    Column("subject_id", Text, nullable=False),
    Column("subject_label", Text),
    # NULL only once a disconnect has deleted the secret.
    Column("credential_ref", Uuid),
    Column("scopes", ARRAY(Text), nullable=False),
    Column("status", Text, nullable=False, server_default=FetchedValue()),
    Column("connected_by", Uuid, ForeignKey(users.c.id)),
    Column("connected_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    Column("last_refresh_at", DateTime(timezone=True)),
    Column("last_error_code", Text),
    UniqueConstraint(
        "workspace_id",
        "product",
        "subject_id",
        name="connections_workspace_id_product_subject_id_key",
    ),
    UniqueConstraint("id", "workspace_id", name="connections_id_workspace_id_key"),
    ForeignKeyConstraint(
        ["workspace_id", "credential_ref"], [secrets.c.workspace_id, secrets.c.id]
    ),
    schema="fp",
)

# One property of a connection, linked to one project (docs/18 section 3.1).
integrations = Table(
    "integrations",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid),
    Column("kind", Text, nullable=False),
    Column("external_account", Text),
    Column("external_property", Text, nullable=False),
    Column("connection_id", Uuid),
    Column("scopes", ARRAY(Text), nullable=False),
    Column("status", Text, nullable=False, server_default=FetchedValue()),
    Column("last_success_at", DateTime(timezone=True)),
    Column("last_error", Text),
    Column("backfill_state", JSONB, nullable=False, server_default=FetchedValue()),
    # Sync now (migration 0049): the last press, and the end of the last pass.
    Column("sync_requested_at", DateTime(timezone=True)),
    Column("last_attempt_at", DateTime(timezone=True)),
    _created_at(),
    UniqueConstraint(
        "workspace_id",
        "kind",
        "external_property",
        name="integrations_workspace_id_kind_external_property_key",
    ),
    UniqueConstraint("id", "workspace_id", name="integrations_id_workspace_id_key"),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"],
        [projects.c.id, projects.c.workspace_id],
        ondelete="CASCADE",
    ),
    ForeignKeyConstraint(
        ["connection_id", "workspace_id"], [connections.c.id, connections.c.workspace_id]
    ),
    schema="fp",
)

# Query text is tenant data, so it is scoped to the workspace (docs/18 section 12.2, A1).
gsc_queries = Table(
    "gsc_queries",
    metadata,
    Column("workspace_id", Uuid, ForeignKey(workspaces.c.id, ondelete="CASCADE"), nullable=False),
    Column("query_hash", LargeBinary, nullable=False),
    Column("query_text", Text, nullable=False),
    Column("normalized_text", Text, nullable=False),
    Column("matched_keyword_ids", ARRAY(Uuid), nullable=False, server_default=FetchedValue()),
    PrimaryKeyConstraint("workspace_id", "query_hash"),
    schema="fp",
)

# Search Console numbers by day, query, page, country and device (docs/18 section 4.2, shape B).
# Partitioned by month on `metric_date`, which is part of the key.
gsc_search_analytics = Table(
    "gsc_search_analytics",
    metadata,
    Column("integration_id", Uuid, nullable=False),
    Column("metric_date", Date, nullable=False),
    Column("search_type", Text, nullable=False),
    Column("query_hash", LargeBinary, nullable=False),
    Column("url_id", BigInteger, nullable=False),
    Column("country_iso3", CHAR(3), nullable=False),
    Column("device", Text, nullable=False),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("clicks", Integer, nullable=False),
    Column("impressions", Integer, nullable=False),
    Column("position_sum", Numeric(14, 2), nullable=False),
    Column("data_state", Text, nullable=False),
    Column("ingested_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    PrimaryKeyConstraint(
        "integration_id",
        "metric_date",
        "search_type",
        "query_hash",
        "url_id",
        "country_iso3",
        "device",
    ),
    ForeignKeyConstraint(
        ["integration_id", "workspace_id"],
        [integrations.c.id, integrations.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="fp",
)


# AI prompt tracking (migration 0018; docs/04-data-model.md section 8). The answer tables are
# partitioned by month on `observed_at`, which is part of every key that names an answer.
ai_engines = Table(
    "engines",
    metadata,
    Column("code", Text, primary_key=True),
    Column("label", Text, nullable=False),
    Column("observation_class", Text, nullable=False),
    Column("vendor", Text, nullable=False),
    Column("exposes_citations", Boolean, nullable=False),
    Column("exposes_fanout", Boolean, nullable=False),
    Column("is_active", Boolean, nullable=False, server_default=FetchedValue()),
    schema="ai",
)

ai_project_engines = Table(
    "project_engines",
    metadata,
    Column("project_id", Uuid, primary_key=True),
    Column("engine_code", Text, ForeignKey(ai_engines.c.code), primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("location_ids", ARRAY(Integer), nullable=False),
    Column("replicates", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("provider_code", Text, ForeignKey(providers.c.code), nullable=False),
    Column("provider_params", JSONB, nullable=False, server_default=FetchedValue()),
    Column("is_enabled", Boolean, nullable=False, server_default=FetchedValue()),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"],
        [projects.c.id, projects.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="ai",
)

ai_prompts = Table(
    "prompts",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("current_version_id", Uuid),
    Column("language_code", Text, nullable=False),
    Column("country_iso", CHAR(2)),
    Column("intent", Text, nullable=False, server_default=FetchedValue()),
    Column("funnel_stage", Text, nullable=False, server_default=FetchedValue()),
    Column("is_branded", Boolean, nullable=False, server_default=FetchedValue()),
    Column("prompt_type", Text, nullable=False, server_default=FetchedValue()),
    Column("prompt_type_source", Text, nullable=False, server_default=FetchedValue()),
    Column("is_branded_source", Text, nullable=False, server_default=FetchedValue()),
    Column("importance", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("expected_frequency", Text, nullable=False, server_default=FetchedValue()),
    Column("source", Text, nullable=False, server_default=FetchedValue()),
    Column("creation_method", Text, nullable=False, server_default=FetchedValue()),
    Column("persona_term_id", Uuid),
    Column("is_active", Boolean, nullable=False, server_default=FetchedValue()),
    Column("created_by", Uuid, ForeignKey(users.c.id)),
    _created_at(),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    Column("deleted_at", DateTime(timezone=True)),
    UniqueConstraint("id", "workspace_id", name="prompts_id_workspace_id_key"),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"],
        [projects.c.id, projects.c.workspace_id],
        ondelete="CASCADE",
    ),
    ForeignKeyConstraint(
        ["persona_term_id", "workspace_id"], [taxonomy_terms.c.id, taxonomy_terms.c.workspace_id]
    ),
    # Checked at commit: a prompt and its first version are written in one transaction.
    ForeignKeyConstraint(
        ["current_version_id", "id", "workspace_id"],
        [
            "ai.prompt_versions.id",
            "ai.prompt_versions.prompt_id",
            "ai.prompt_versions.workspace_id",
        ],
        name="prompts_current_version_fk",
        use_alter=True,
        deferrable=True,
        initially="DEFERRED",
    ),
    schema="ai",
)

ai_prompt_versions = Table(
    "prompt_versions",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("prompt_id", Uuid, nullable=False),
    Column("version_no", Integer, nullable=False),
    Column("text", Text, nullable=False),
    Column("text_hash", LargeBinary, nullable=False),
    Column("context_preamble", Text),
    _created_at(),
    Column("created_by", Uuid, ForeignKey(users.c.id)),
    Column("change_kind", Text, nullable=False),
    Column("change_reason", Text),
    UniqueConstraint("prompt_id", "version_no", name="prompt_versions_prompt_id_version_no_key"),
    UniqueConstraint("prompt_id", "text_hash", name="prompt_versions_prompt_id_text_hash_key"),
    UniqueConstraint("id", "workspace_id", name="prompt_versions_id_workspace_id_key"),
    UniqueConstraint(
        "id", "prompt_id", "workspace_id", name="prompt_versions_id_prompt_id_workspace_id_key"
    ),
    ForeignKeyConstraint(
        ["prompt_id", "workspace_id"],
        [ai_prompts.c.id, ai_prompts.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="ai",
)

ai_prompt_terms = Table(
    "prompt_terms",
    metadata,
    Column("prompt_id", Uuid, primary_key=True),
    Column("term_id", Uuid, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("assigned_by", Text, nullable=False, server_default=FetchedValue()),
    ForeignKeyConstraint(
        ["prompt_id", "workspace_id"],
        [ai_prompts.c.id, ai_prompts.c.workspace_id],
        ondelete="CASCADE",
    ),
    ForeignKeyConstraint(
        ["term_id", "workspace_id"],
        [taxonomy_terms.c.id, taxonomy_terms.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="ai",
)

ai_observations = Table(
    "observations",
    metadata,
    Column("id", BigInteger, primary_key=True, server_default=FetchedValue()),
    Column("observed_at", DateTime(timezone=True), primary_key=True),
    Column("observed_date", Date, nullable=False),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("engine_code", Text, ForeignKey(ai_engines.c.code), nullable=False),
    Column("observation_class", Text, nullable=False),
    Column("prompt_id", Uuid),
    Column("prompt_version_id", Uuid),
    Column("serp_snapshot_id", BigInteger),
    Column("serp_observed_at", DateTime(timezone=True)),
    Column("tracked_keyword_id", Uuid),
    Column("query_text", Text, nullable=False),
    Column("collection_run_id", Uuid),
    Column("collection_task_id", BigInteger),
    Column("replicate_index", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("location_id", Integer),
    Column("language_code", Text),
    Column("device", Text),
    Column("provider_code", Text, nullable=False),
    Column("provider_endpoint", Text, nullable=False),
    Column("provider_task_id", Text),
    Column("model_reported", Text),
    Column("model_requested", Text),
    Column("status", Text, nullable=False),
    Column("answer_text", Text),
    Column("answer_markdown", Text),
    Column("answer_html_available", Boolean, nullable=False, server_default=FetchedValue()),
    Column("answer_char_count", Integer),
    Column("answer_hash", LargeBinary),
    Column("has_citations", Boolean, nullable=False),
    Column("citation_count", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("fanout_count", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("raw_payload_id", BigInteger, ForeignKey(raw_payloads.c.id), nullable=False),
    Column("adapter_version", SmallInteger, nullable=False),
    Column("normalizer_version", SmallInteger, nullable=False),
    Column("canonicalizer_version", SmallInteger, nullable=False),
    Column("latency_ms", Integer),
    Column("cost_usd", Numeric(14, 6)),
    Column("retry_count", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("error_code", Text),
    Column("served_from_cache", Boolean, nullable=False, server_default=FetchedValue()),
    Column("provider_extras", JSONB),
    Column("superseded_by", BigInteger),
    UniqueConstraint(
        "id", "observed_at", "workspace_id", name="observations_id_observed_at_workspace_id_key"
    ),
    UniqueConstraint("collection_task_id", "observed_at", name="observations_one_per_task"),
    schema="ai",
)


def _answer_key() -> ForeignKeyConstraint:
    """The answer a row of a child table belongs to, in the row's own workspace."""
    return ForeignKeyConstraint(
        ["observation_id", "observed_at", "workspace_id"],
        [ai_observations.c.id, ai_observations.c.observed_at, ai_observations.c.workspace_id],
        ondelete="CASCADE",
    )


ai_citations = Table(
    "citations",
    metadata,
    Column("observation_id", BigInteger, primary_key=True),
    Column("observed_at", DateTime(timezone=True), primary_key=True),
    Column("citation_index", SmallInteger, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("engine_code", Text, nullable=False),
    Column("url_id", BigInteger, nullable=False),
    Column("domain_id", Integer, nullable=False),
    Column("raw_url", Text, nullable=False),
    Column("title", Text),
    Column("source_name", Text),
    Column("citation_kind", Text, nullable=False),
    Column("first_char_offset", Integer),
    Column("answer_block_index", SmallInteger),
    Column("occurrences", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("domain_role", Text, nullable=False),
    Column("role_entity_id", Uuid),
    Column("referral_tag", Text),
    Column("flags", ARRAY(Text), nullable=False, server_default=FetchedValue()),
    Column("quote", Text),
    _answer_key(),
    schema="ai",
)

ai_retrieval_results = Table(
    "retrieval_results",
    metadata,
    Column("observation_id", BigInteger, primary_key=True),
    Column("observed_at", DateTime(timezone=True), primary_key=True),
    Column("result_index", SmallInteger, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("engine_code", Text, nullable=False),
    Column("url_id", BigInteger, nullable=False),
    Column("domain_id", Integer, nullable=False),
    Column("title", Text),
    Column("was_cited", Boolean, nullable=False),
    Column("domain_role", Text, nullable=False),
    Column("role_entity_id", Uuid),
    _answer_key(),
    schema="ai",
)

ai_derivations = Table(
    "derivations",
    metadata,
    Column("id", Integer, primary_key=True, server_default=FetchedValue()),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("extractor_version", SmallInteger, nullable=False),
    Column("entity_config_version", Integer, nullable=False),
    Column("recommendation_version", SmallInteger, nullable=False),
    Column("sentiment_version", SmallInteger, nullable=False),
    _created_at(),
    UniqueConstraint(
        "project_id",
        "extractor_version",
        "entity_config_version",
        "recommendation_version",
        "sentiment_version",
        name="derivations_identity",
    ),
    UniqueConstraint("id", "workspace_id", name="derivations_id_workspace_id_key"),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"],
        [projects.c.id, projects.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="ai",
)

ai_entity_mentions = Table(
    "entity_mentions",
    metadata,
    Column("observation_id", BigInteger, primary_key=True),
    Column("observed_at", DateTime(timezone=True), primary_key=True),
    Column("entity_id", Uuid, primary_key=True),
    Column("derivation_id", Integer, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("engine_code", Text, nullable=False),
    Column("role", Text, nullable=False),
    Column("mention_count", SmallInteger, nullable=False),
    Column("first_char_offset", Integer, nullable=False),
    Column("mention_order", SmallInteger),
    Column("prominence", Numeric(5, 4), nullable=False),
    Column("structured_rank", SmallInteger),
    Column("structured_list_size", SmallInteger),
    Column("is_recommended", Boolean),
    Column("recommendation_method", Text),
    Column("sentiment", Text),
    Column("sentiment_method", Text),
    Column("match_method", Text, nullable=False),
    Column("mention_status", Text, nullable=False, server_default=FetchedValue()),
    Column("structured_list_index", SmallInteger),
    Column("confidence", Numeric(4, 3), nullable=False),
    Column("evidence_spans", ARRAY(INT4RANGE), nullable=False),
    Column("is_current", Boolean, nullable=False, server_default=FetchedValue()),
    _answer_key(),
    ForeignKeyConstraint(
        ["derivation_id", "workspace_id"], [ai_derivations.c.id, ai_derivations.c.workspace_id]
    ),
    schema="ai",
)

ai_observation_brands = Table(
    "observation_brands",
    metadata,
    Column("observation_id", BigInteger, primary_key=True),
    Column("observed_at", DateTime(timezone=True), primary_key=True),
    Column("brand_key", Text, primary_key=True),
    Column("derivation_id", Integer, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("engine_code", Text, nullable=False),
    Column("display_name", Text, nullable=False),
    Column("mention_count", SmallInteger, nullable=False),
    Column("first_char_offset", Integer, nullable=False),
    Column("rule", Text, nullable=False),
    # Null for a row an extractor before version 4 wrote: no verdict, not a "no"
    Column("is_recommended", Boolean),
    Column("is_current", Boolean, nullable=False, server_default=FetchedValue()),
    _answer_key(),
    ForeignKeyConstraint(
        ["derivation_id", "workspace_id"], [ai_derivations.c.id, ai_derivations.c.workspace_id]
    ),
    schema="ai",
)

ai_observation_facts = Table(
    "observation_facts",
    metadata,
    Column("observation_id", BigInteger, primary_key=True),
    Column("observed_at", DateTime(timezone=True), primary_key=True),
    Column("derivation_id", Integer, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("observed_date", Date, nullable=False),
    Column("engine_code", Text, nullable=False),
    Column("observation_class", Text, nullable=False),
    Column("prompt_id", Uuid),
    Column("prompt_version_id", Uuid),
    Column("tracked_keyword_id", Uuid),
    Column("replicate_index", SmallInteger, nullable=False),
    Column("location_id", Integer),
    Column("is_valid", Boolean, nullable=False),
    Column("own_mentioned", Boolean, nullable=False),
    Column("own_domain_cited", Boolean, nullable=False),
    Column("own_recommended", Boolean),
    Column("own_structured_rank", SmallInteger),
    Column("own_prominence", Numeric(5, 4)),
    Column("own_mention_order", SmallInteger),
    Column("own_sentiment", Text),
    Column("own_citation_count", SmallInteger, nullable=False),
    Column("total_citation_count", SmallInteger, nullable=False),
    Column("tracked_entities_mentioned", SmallInteger, nullable=False),
    Column("competitor_mentions", ARRAY(Uuid), nullable=False, server_default=FetchedValue()),
    Column("competitor_cited", ARRAY(Uuid), nullable=False, server_default=FetchedValue()),
    Column("had_structured_list", Boolean, nullable=False),
    Column("is_current", Boolean, nullable=False, server_default=FetchedValue()),
    Column("computed_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    _answer_key(),
    ForeignKeyConstraint(
        ["derivation_id", "workspace_id"], [ai_derivations.c.id, ai_derivations.c.workspace_id]
    ),
    schema="ai",
)

ai_observation_screenshots = Table(
    "observation_screenshots",
    metadata,
    Column("observation_id", BigInteger, primary_key=True),
    Column("observed_at", DateTime(timezone=True), primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("storage_key", Text, nullable=False),
    Column("width", Integer, nullable=False),
    Column("height", Integer, nullable=False),
    Column("byte_size", Integer, nullable=False),
    Column("truncated", Boolean, nullable=False),
    Column("cost_usd", Numeric(14, 6), nullable=False),
    Column("provider_task_id", Text, nullable=False),
    Column("captured_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    Column("captured_by", Uuid, ForeignKey(users.c.id)),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="ai",
)

page_tier_levels = Table(
    "page_tier_levels",
    metadata,
    _id(),
    Column("workspace_id", Uuid, ForeignKey(workspaces.c.id, ondelete="CASCADE"), nullable=False),
    Column("position", SmallInteger, nullable=False),
    Column("name", Text, nullable=False),
    Column("description", Text, nullable=False, server_default=FetchedValue()),
    _created_at(),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    UniqueConstraint("id", "workspace_id", name="page_tier_levels_id_workspace_id_key"),
    UniqueConstraint("workspace_id", "position", name="page_tier_levels_position_key"),
    schema="core",
)

tier_rules = Table(
    "tier_rules",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("position", Integer, nullable=False),
    Column("match_type", Text, nullable=False),
    Column("value", Text, nullable=False),
    Column("tier_id", Uuid, nullable=False),
    Column("created_by", Uuid, ForeignKey(users.c.id)),
    _created_at(),
    UniqueConstraint("id", "workspace_id", name="tier_rules_id_workspace_id_key"),
    UniqueConstraint("project_id", "position", name="tier_rules_position_key"),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    ForeignKeyConstraint(
        ["tier_id", "workspace_id"], [page_tier_levels.c.id, page_tier_levels.c.workspace_id]
    ),
    schema="core",
)

project_pages = Table(
    "project_pages",
    metadata,
    Column("project_id", Uuid, primary_key=True),
    Column("url_id", BigInteger, ForeignKey(urls.c.id), primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("tier_id", Uuid),
    Column("tier_source", Text, nullable=False),
    Column("rule_id", Uuid),
    Column("set_by", Uuid, ForeignKey(users.c.id)),
    Column("set_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    ForeignKeyConstraint(
        ["tier_id", "workspace_id"], [page_tier_levels.c.id, page_tier_levels.c.workspace_id]
    ),
    ForeignKeyConstraint(
        ["rule_id", "workspace_id"],
        [tier_rules.c.id, tier_rules.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="core",
)

page_terms = Table(
    "page_terms",
    metadata,
    Column("project_id", Uuid, primary_key=True),
    Column("url_id", BigInteger, ForeignKey(urls.c.id), primary_key=True),
    Column("term_id", Uuid, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    _created_at(),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    ForeignKeyConstraint(
        ["term_id", "workspace_id"],
        [taxonomy_terms.c.id, taxonomy_terms.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="core",
)

page_notes = Table(
    "page_notes",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("url_id", BigInteger, ForeignKey(urls.c.id), nullable=False),
    Column("author_id", Uuid, ForeignKey(users.c.id), nullable=False),
    Column("body", Text, nullable=False),
    Column("mentions", JSONB, nullable=False, server_default=FetchedValue()),
    _created_at(),
    Column("edited_at", DateTime(timezone=True)),
    Column("deleted_at", DateTime(timezone=True)),
    Column("deleted_by", Uuid, ForeignKey(users.c.id)),
    UniqueConstraint("id", "workspace_id"),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="core",
)

keyword_notes = Table(
    "keyword_notes",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("tracked_keyword_id", Uuid, nullable=False),
    Column("author_id", Uuid, ForeignKey(users.c.id), nullable=False),
    Column("body", Text, nullable=False),
    Column("mentions", JSONB, nullable=False, server_default=FetchedValue()),
    _created_at(),
    Column("edited_at", DateTime(timezone=True)),
    Column("deleted_at", DateTime(timezone=True)),
    Column("deleted_by", Uuid, ForeignKey(users.c.id)),
    UniqueConstraint("id", "workspace_id"),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    ForeignKeyConstraint(
        ["tracked_keyword_id", "project_id", "workspace_id"],
        [tracked_keywords.c.id, tracked_keywords.c.project_id, tracked_keywords.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="core",
)

page_note_attachments = Table(
    "page_note_attachments",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("url_id", BigInteger, ForeignKey(urls.c.id), nullable=False),
    Column("note_id", Uuid),
    Column("uploaded_by", Uuid, ForeignKey(users.c.id), nullable=False),
    Column("storage_key", Text, nullable=False, unique=True),
    Column("original_name", Text, nullable=False),
    Column("size_bytes", BigInteger, nullable=False),
    Column("content_type", Text, nullable=False),
    _created_at(),
    Column("removed_at", DateTime(timezone=True)),
    ForeignKeyConstraint(["note_id", "workspace_id"], [page_notes.c.id, page_notes.c.workspace_id]),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="core",
)

keyword_note_attachments = Table(
    "keyword_note_attachments",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("tracked_keyword_id", Uuid, nullable=False),
    Column("note_id", Uuid),
    Column("uploaded_by", Uuid, ForeignKey(users.c.id), nullable=False),
    Column("storage_key", Text, nullable=False, unique=True),
    Column("original_name", Text, nullable=False),
    Column("size_bytes", BigInteger, nullable=False),
    Column("content_type", Text, nullable=False),
    _created_at(),
    Column("removed_at", DateTime(timezone=True)),
    ForeignKeyConstraint(
        ["note_id", "workspace_id"], [keyword_notes.c.id, keyword_notes.c.workspace_id]
    ),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    ForeignKeyConstraint(
        ["tracked_keyword_id", "project_id", "workspace_id"],
        [tracked_keywords.c.id, tracked_keywords.c.project_id, tracked_keywords.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="core",
)

prompt_notes = Table(
    "prompt_notes",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("prompt_id", Uuid, nullable=False),
    Column("author_id", Uuid, ForeignKey(users.c.id), nullable=False),
    Column("body", Text, nullable=False),
    Column("mentions", JSONB, nullable=False, server_default=FetchedValue()),
    _created_at(),
    Column("edited_at", DateTime(timezone=True)),
    Column("deleted_at", DateTime(timezone=True)),
    Column("deleted_by", Uuid, ForeignKey(users.c.id)),
    UniqueConstraint("id", "workspace_id"),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    ForeignKeyConstraint(
        ["prompt_id", "workspace_id"],
        [ai_prompts.c.id, ai_prompts.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="core",
)

prompt_note_attachments = Table(
    "prompt_note_attachments",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("prompt_id", Uuid, nullable=False),
    Column("note_id", Uuid),
    Column("uploaded_by", Uuid, ForeignKey(users.c.id), nullable=False),
    Column("storage_key", Text, nullable=False, unique=True),
    Column("original_name", Text, nullable=False),
    Column("size_bytes", BigInteger, nullable=False),
    Column("content_type", Text, nullable=False),
    _created_at(),
    Column("removed_at", DateTime(timezone=True)),
    ForeignKeyConstraint(
        ["note_id", "workspace_id"], [prompt_notes.c.id, prompt_notes.c.workspace_id]
    ),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    ForeignKeyConstraint(
        ["prompt_id", "workspace_id"],
        [ai_prompts.c.id, ai_prompts.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="core",
)

crawl_runs = Table(
    "crawl_runs",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("trigger", Text, nullable=False),
    Column("state", Text, nullable=False, server_default=FetchedValue()),
    Column("target_host", Text, nullable=False),
    Column("settings", JSONB, nullable=False),
    Column("ceiling", Integer, nullable=False),
    Column("provider_task_id", Text),
    Column("pages_found", Integer, nullable=False, server_default=FetchedValue()),
    Column("pages_crawled", Integer, nullable=False, server_default=FetchedValue()),
    Column("sitemap_pages", Integer),
    Column("estimated_cost_usd", Numeric(14, 6)),
    Column("cost_usd", Numeric(14, 6)),
    Column("stop_reason", Text),
    Column("previous_run_id", Uuid),
    Column("enrich_state", Text, nullable=False, server_default=FetchedValue()),
    Column("enrich_phase", Text),
    Column("enrich_failures", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("enrich_offset", BigInteger, nullable=False, server_default=FetchedValue()),
    Column("links_compared", Boolean, nullable=False, server_default=FetchedValue()),
    Column("pages_blocked", Integer),
    Column("progress_at", DateTime(timezone=True)),
    Column("pages_variant", Integer),
    # Migration 0048: the oldest HTML reader that read the crawl, and its pages with few links.
    Column("html_reader_version", SmallInteger),
    Column("pages_links_suspect", Integer),
    Column("error_code", Text),
    Column("error_message", Text),
    Column("cancel_requested", Boolean, nullable=False, server_default=FetchedValue()),
    Column("ingest_phase", Text),
    Column("ingest_token", Text),
    Column("ingest_offset", Integer, nullable=False, server_default=FetchedValue()),
    Column("ingest_failures", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("start_url_id", BigInteger, ForeignKey(urls.c.id)),
    Column("equity_lost_to_errors", Float),
    Column("equity_p25", Float),
    Column("links_stored", Integer, nullable=False, server_default=FetchedValue()),
    Column("links_dropped_at", DateTime(timezone=True)),
    Column("tier_flow_stale", Boolean, nullable=False, server_default=FetchedValue()),
    Column("requested_by", Uuid, ForeignKey(users.c.id)),
    _created_at(),
    Column("submitted_at", DateTime(timezone=True)),
    Column("crawled_at", DateTime(timezone=True)),
    Column("finished_at", DateTime(timezone=True)),
    UniqueConstraint("id", "workspace_id", name="crawl_runs_id_workspace_id_key"),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="seo",
)


def _run_key() -> ForeignKeyConstraint:
    """The crawl a row belongs to, in the row's own workspace."""
    return ForeignKeyConstraint(
        ["run_id", "workspace_id"], [crawl_runs.c.id, crawl_runs.c.workspace_id], ondelete="CASCADE"
    )


crawl_pages = Table(
    "crawl_pages",
    metadata,
    Column("run_id", Uuid, primary_key=True),
    Column("url_id", BigInteger, ForeignKey(urls.c.id), primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("crawled_url", Text, nullable=False),
    Column("status_code", SmallInteger),
    Column("resource_type", Text, nullable=False),
    Column("redirect_url_id", BigInteger, ForeignKey(urls.c.id)),
    Column("is_indexable", Boolean, nullable=False, server_default=FetchedValue()),
    Column("non_indexable_reason", Text),
    Column("canonical_url_id", BigInteger, ForeignKey(urls.c.id)),
    Column("variant_of_url_id", BigInteger, ForeignKey(urls.c.id)),
    Column("title", Text),
    Column("in_sitemap", Boolean, nullable=False, server_default=FetchedValue()),
    Column("links_state", Text, nullable=False, server_default=FetchedValue()),
    Column("click_depth", Integer),
    Column("depth_without_auto", Integer),
    Column("equity_share", Float),
    *(
        Column(name, Integer, nullable=False, server_default=FetchedValue())
        for name in (
            "linking_pages_editorial",
            "linking_pages_auto",
            "linking_pages_template",
            "linking_pages_all",
            "outlinks_editorial",
            "outlinks_auto",
            "outlinks_template",
            "outlinks_all",
            "broken_outlinks",
            "redirect_outlinks",
            "non_indexable_outlinks",
        )
    ),
    Column("top_anchor", Text),
    Column("is_orphan", Boolean, nullable=False, server_default=FetchedValue()),
    Column("is_editorial_orphan", Boolean, nullable=False, server_default=FetchedValue()),
    Column("deep_only_through_auto", Boolean, nullable=False, server_default=FetchedValue()),
    Column("editorial_anchors", Integer, nullable=False, server_default=FetchedValue()),
    Column("generic_anchors", Integer, nullable=False, server_default=FetchedValue()),
    Column("sitemap_lastmod", DateTime(timezone=True)),
    # What the page's own HTML says (migration 0047); null until `facts_read`.
    Column("facts_read", Boolean, nullable=False, server_default=FetchedValue()),
    Column("meta_description", Text),
    Column("h1_count", SmallInteger),
    Column("word_count", Integer),
    Column("text_hash", BigInteger),
    Column("images_without_alt", SmallInteger),
    Column("og_complete", Boolean),
    Column("jsonld_errors", SmallInteger),
    Column("hreflang_errors", SmallInteger),
    Column("http_resources", SmallInteger),
    Column("response_ms", Integer),
    # Migration 0048: the links in the HTML against the links read; null until checked.
    Column("html_anchors", SmallInteger),
    Column("links_read", SmallInteger),
    Column("links_suspect", Boolean),
    _run_key(),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="seo",
)

crawl_links = Table(
    "crawl_links",
    metadata,
    Column("run_id", Uuid, primary_key=True),
    Column("id", BigInteger, primary_key=True, server_default=FetchedValue()),
    Column("workspace_id", Uuid, nullable=False),
    Column("source_url_id", BigInteger, nullable=False),
    Column("target_url_id", BigInteger, nullable=False),
    Column("anchor", Text, nullable=False, server_default=FetchedValue()),
    Column("kind", Text, nullable=False),
    Column("placement", Text, nullable=False),
    Column("scope", Text, nullable=False),
    Column("rel", ARRAY(Text), nullable=False, server_default=FetchedValue()),
    Column("is_followed", Boolean, nullable=False),
    Column("occurrences", SmallInteger, nullable=False, server_default=FetchedValue()),
    Column("container_hash", BigInteger),
    Column("template_candidate", Boolean, nullable=False, server_default=FetchedValue()),
    Column("folded_from_url_id", BigInteger),
    Column("ignored", Boolean, nullable=False, server_default=FetchedValue()),
    _run_key(),
    schema="seo",
)

crawl_tier_flow = Table(
    "crawl_tier_flow",
    metadata,
    Column("run_id", Uuid, nullable=False),
    Column("workspace_id", Uuid, nullable=False),
    Column("scope", Text, nullable=False),
    Column("from_tier_id", Uuid),
    Column("to_tier_id", Uuid),
    Column("links", Integer, nullable=False),
    UniqueConstraint(
        "run_id",
        "scope",
        "from_tier_id",
        "to_tier_id",
        name="crawl_tier_flow_cell_key",
        postgresql_nulls_not_distinct=True,
    ),
    _run_key(),
    schema="seo",
)

crawl_tier_stats = Table(
    "crawl_tier_stats",
    metadata,
    Column("run_id", Uuid, nullable=False),
    Column("workspace_id", Uuid, nullable=False),
    Column("tier_id", Uuid),
    Column("pages", Integer, nullable=False),
    Column("equity_share", Float, nullable=False),
    Column("average_depth", Float),
    UniqueConstraint(
        "run_id", "tier_id", name="crawl_tier_stats_tier_key", postgresql_nulls_not_distinct=True
    ),
    _run_key(),
    schema="seo",
)

crawl_link_changes = Table(
    "crawl_link_changes",
    metadata,
    Column("run_id", Uuid, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("change", Text, primary_key=True),
    Column("scope", Text, primary_key=True),
    Column("source_url_id", BigInteger, primary_key=True),
    Column("target_url_id", BigInteger, primary_key=True),
    Column("placement", Text, nullable=False),
    Column("anchor", Text, nullable=False, server_default=FetchedValue()),
    Column("still_linked_by", Text),
    _run_key(),
    schema="seo",
)

crawl_page_changes = Table(
    "crawl_page_changes",
    metadata,
    Column("run_id", Uuid, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("url_id", BigInteger, primary_key=True),
    Column("is_new", Boolean, nullable=False),
    Column("editorial_in_delta", Integer),
    Column("equity_points", Float),
    Column("depth_state", Text),
    Column("depth_delta", Integer),
    _run_key(),
    schema="seo",
)

crawl_alerts = Table(
    "crawl_alerts",
    metadata,
    Column("run_id", Uuid, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("lost_links", Integer, nullable=False),
    Column("max_position", SmallInteger, nullable=False),
    Column("threshold", SmallInteger, nullable=False),
    Column("channel", Text, nullable=False),
    Column("delivery_state", Text, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    _run_key(),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="seo",
)

crawl_mentions = Table(
    "crawl_mentions",
    metadata,
    Column("run_id", Uuid, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("source_url_id", BigInteger, primary_key=True),
    Column("target_url_id", BigInteger, primary_key=True),
    Column("phrase", Text, nullable=False),
    Column("context", Text, nullable=False),
    Column("origin", Text, nullable=False),
    _run_key(),
    schema="seo",
)

link_opportunity_decisions = Table(
    "link_opportunity_decisions",
    metadata,
    Column("project_id", Uuid, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("source_url_id", BigInteger, primary_key=True),
    Column("target_url_id", BigInteger, primary_key=True),
    Column("status", Text, nullable=False),
    Column("decided_by", Uuid, ForeignKey(users.c.id)),
    Column("decided_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="core",
)

client_summary_shares = Table(
    "client_summary_shares",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("token_hash", LargeBinary, nullable=False),
    Column("created_by", Uuid, ForeignKey(users.c.id), nullable=False),
    _created_at(),
    Column("expires_at", DateTime(timezone=True), nullable=False),
    Column("revoked_at", DateTime(timezone=True)),
    Column("revoked_by", Uuid, ForeignKey(users.c.id)),
    UniqueConstraint("token_hash", name="client_summary_shares_token_hash_key"),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="core",
)

ai_report_shares = Table(
    "ai_report_shares",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("token_hash", LargeBinary, nullable=False),
    Column("created_by", Uuid, ForeignKey(users.c.id), nullable=False),
    _created_at(),
    Column("expires_at", DateTime(timezone=True), nullable=False),
    Column("revoked_at", DateTime(timezone=True)),
    Column("revoked_by", Uuid, ForeignKey(users.c.id)),
    UniqueConstraint("token_hash", name="ai_report_shares_token_hash_key"),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="core",
)

ai_report_schedules = Table(
    "ai_report_schedules",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("frequency", Text, nullable=False),
    Column("recipients", ARRAY(Text), nullable=False),
    Column("paused", Boolean, nullable=False, server_default=FetchedValue()),
    Column("next_run_at", DateTime(timezone=True), nullable=False),
    Column("last_sent_at", DateTime(timezone=True)),
    Column("last_error", Text),
    Column("created_by", Uuid, ForeignKey(users.c.id), nullable=False),
    _created_at(),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="core",
)

keyword_prompt_links = Table(
    "keyword_prompt_links",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("keyword_id", Uuid, nullable=False),
    Column("prompt_id", Uuid, nullable=False),
    Column("link_type", Text, nullable=False),
    Column("confidence", Numeric(4, 3)),
    Column("is_primary", Boolean, nullable=False, server_default=FetchedValue()),
    Column("status", Text, nullable=False, server_default=FetchedValue()),
    Column("method_version", SmallInteger),
    Column("created_by", Uuid, ForeignKey(users.c.id)),
    _created_at(),
    UniqueConstraint(
        "project_id",
        "keyword_id",
        "prompt_id",
        name="keyword_prompt_links_project_id_keyword_id_prompt_id_key",
    ),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    ForeignKeyConstraint(
        ["keyword_id", "workspace_id"], [keywords.c.id, keywords.c.workspace_id], ondelete="CASCADE"
    ),
    ForeignKeyConstraint(
        ["prompt_id", "workspace_id"],
        [ai_prompts.c.id, ai_prompts.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="core",
)

tier_suggestion_dismissals = Table(
    "tier_suggestion_dismissals",
    metadata,
    Column("project_id", Uuid, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("url_id", BigInteger, primary_key=True),
    Column("dismissed_by", Uuid, ForeignKey(users.c.id)),
    Column("dismissed_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="core",
)

gsc_page_daily = Table(
    "gsc_page_daily",
    metadata,
    Column("integration_id", Uuid, primary_key=True),
    Column("metric_date", Date, primary_key=True),
    Column("url_id", BigInteger, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("clicks", Integer, nullable=False),
    Column("impressions", Integer, nullable=False),
    Column("ingested_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    # Position x impressions of the day; null on rows stored before migration 0045.
    Column("position_sum", Numeric(14, 2)),
    # `final` for a day Google has finalised, `all` for a fresh day that may still change (0050).
    Column("data_state", Text, nullable=False, server_default=FetchedValue()),
    ForeignKeyConstraint(
        ["integration_id", "workspace_id"],
        [integrations.c.id, integrations.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="fp",
)

gsc_page_forms = Table(
    "gsc_page_forms",
    metadata,
    Column("integration_id", Uuid, primary_key=True),
    Column("url_id", BigInteger, ForeignKey(urls.c.id), primary_key=True),
    Column("page", Text, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("last_seen", Date, nullable=False),
    ForeignKeyConstraint(
        ["integration_id", "workspace_id"],
        [integrations.c.id, integrations.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="fp",
)

gsc_page_fetches = Table(
    "gsc_page_fetches",
    metadata,
    Column("integration_id", Uuid, primary_key=True),
    Column("url_id", BigInteger, ForeignKey(urls.c.id), primary_key=True),
    Column("kind", Text, primary_key=True),
    Column("date_from", Date, primary_key=True),
    Column("date_to", Date, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("row_count", Integer, nullable=False),
    Column("truncated", Boolean, nullable=False, server_default=FetchedValue()),
    Column("query_count", Integer),
    Column("query_count_capped", Boolean, nullable=False, server_default=FetchedValue()),
    Column("fetched_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    ForeignKeyConstraint(
        ["integration_id", "workspace_id"],
        [integrations.c.id, integrations.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="fp",
)

gsc_page_breakdown = Table(
    "gsc_page_breakdown",
    metadata,
    Column("integration_id", Uuid, primary_key=True),
    Column("url_id", BigInteger, ForeignKey(urls.c.id), primary_key=True),
    Column("date_from", Date, primary_key=True),
    Column("date_to", Date, primary_key=True),
    Column("dimension", Text, primary_key=True),
    Column("key", Text, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("clicks", Integer, nullable=False),
    Column("impressions", Integer, nullable=False),
    Column("position_sum", Numeric(14, 2), nullable=False),
    ForeignKeyConstraint(
        ["integration_id", "workspace_id"],
        [integrations.c.id, integrations.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="fp",
)

tracked_pages = Table(
    "tracked_pages",
    metadata,
    Column("project_id", Uuid, primary_key=True),
    Column("url_id", BigInteger, ForeignKey(urls.c.id), primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("added_by", Uuid, ForeignKey(users.c.id)),
    Column("added_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="core",
)

ai_referrer_rules = Table(
    "ai_referrer_rules",
    metadata,
    Column("rule_set_version", SmallInteger, primary_key=True),
    Column("rule_id", SmallInteger, primary_key=True),
    Column("match_field", Text, nullable=False),
    Column("match_type", Text, nullable=False),
    Column("pattern", Text, nullable=False),
    Column("assistant_code", Text, nullable=False),
    Column("operator", Text, nullable=False),
    Column("confidence", Text, nullable=False),
    Column("notes", Text),
    UniqueConstraint("rule_set_version", "match_field", "match_type", "pattern"),
    schema="fp",
)

ai_referral_daily = Table(
    "ai_referral_daily",
    metadata,
    Column("project_id", Uuid, primary_key=True),
    Column("integration_id", Uuid, primary_key=True),
    Column("metric_date", Date, primary_key=True),
    Column("origin", Text, nullable=False),
    Column("classifier", Text, primary_key=True),
    Column("rules_version", SmallInteger, primary_key=True),
    Column("assistant_code", Text, primary_key=True),
    Column("landing_url_id", BigInteger, primary_key=True, server_default=FetchedValue()),
    Column("workspace_id", Uuid, nullable=False),
    Column("unit", Text, nullable=False),
    Column("sessions", Integer),
    Column("engaged_sessions", Integer),
    Column("key_events", Numeric(14, 2)),
    Column("total_revenue", Numeric(14, 2)),
    Column("requests", BigInteger),
    Column("is_current", Boolean, nullable=False, server_default=FetchedValue()),
    Column("computed_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    ForeignKeyConstraint(
        ["integration_id", "workspace_id"],
        [integrations.c.id, integrations.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="fp",
)

ga4_traffic_daily = Table(
    "ga4_traffic_daily",
    metadata,
    Column("integration_id", Uuid, primary_key=True),
    Column("metric_date", Date, primary_key=True),
    Column("channel_group", Text, primary_key=True),
    Column("source", Text, primary_key=True),
    Column("medium", Text, primary_key=True),
    Column("landing_url_id", BigInteger, primary_key=True, server_default=FetchedValue()),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("sessions", Integer, nullable=False),
    Column("engaged_sessions", Integer, nullable=False),
    Column("key_events", Numeric(14, 2), nullable=False),
    Column("revenue", Numeric(14, 2), nullable=False),
    # `final`, or `partial` for the property's current day, which may still change (0051).
    Column("data_state", Text, nullable=False, server_default=FetchedValue()),
    Column("ingested_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    ForeignKeyConstraint(
        ["integration_id", "workspace_id"],
        [integrations.c.id, integrations.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="fp",
)

alert_rules = Table(
    "alert_rules",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("name", Text, nullable=False),
    Column("rule_type", Text, nullable=False),
    Column("scope", JSONB, nullable=False, server_default=FetchedValue()),
    Column("params", JSONB, nullable=False, server_default=FetchedValue()),
    Column("channels", ARRAY(Text), nullable=False, server_default=FetchedValue()),
    Column("digest_mode", Text, nullable=False, server_default=FetchedValue()),
    Column("is_active", Boolean, nullable=False, server_default=FetchedValue()),
    _created_at(),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    UniqueConstraint("id", "workspace_id", name="alert_rules_id_workspace_id_key"),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="ops",
)

alert_events = Table(
    "alert_events",
    metadata,
    Column("id", BigInteger, primary_key=True, server_default=FetchedValue()),
    Column("rule_id", Uuid, nullable=False),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("subject_type", Text, nullable=False),
    Column("subject_id", Text, nullable=False),
    Column("subject_label", Text, nullable=False),
    Column("dedupe_key", Text, nullable=False),
    Column("event_kind", Text, nullable=False),
    Column("severity", Text, nullable=False),
    Column("evidence", JSONB, nullable=False),
    Column("occurred_at", DateTime(timezone=True), nullable=False),
    Column("notified_at", DateTime(timezone=True)),
    Column("acknowledged_by", Uuid, ForeignKey(users.c.id, ondelete="SET NULL")),
    Column("acknowledged_at", DateTime(timezone=True)),
    UniqueConstraint("dedupe_key", name="alert_events_dedupe_key_key"),
    ForeignKeyConstraint(
        ["rule_id", "workspace_id"],
        [alert_rules.c.id, alert_rules.c.workspace_id],
        ondelete="CASCADE",
    ),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="ops",
)

alert_cursors = Table(
    "alert_cursors",
    metadata,
    Column("project_id", Uuid, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("last_completed_at", DateTime(timezone=True), nullable=False),
    Column("last_rank_event_id", BigInteger, nullable=False, server_default=FetchedValue()),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="ops",
)

page_snapshots = Table(
    "page_snapshots",
    metadata,
    Column("id", BigInteger, primary_key=True, server_default=FetchedValue()),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("url_id", BigInteger, ForeignKey(urls.c.id), nullable=False),
    Column("run_id", Uuid, nullable=False),
    Column("taken_at", DateTime(timezone=True), nullable=False),
    Column("title", Text),
    Column("description", Text),
    Column("headings", JSONB, nullable=False, server_default=FetchedValue()),
    Column("words", Integer, nullable=False),
    Column("links_all", Integer, nullable=False),
    Column("links_editorial", Integer, nullable=False),
    Column("canonical", Text),
    Column("main_hash", LargeBinary, nullable=False),
    Column("full_hash", LargeBinary, nullable=False),
    UniqueConstraint("id", "workspace_id", name="page_snapshots_id_workspace_id_key"),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="seo",
)

page_checks = Table(
    "page_checks",
    metadata,
    Column("run_id", Uuid, primary_key=True),
    Column("url_id", BigInteger, ForeignKey(urls.c.id), primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("main_hash", LargeBinary, nullable=False),
    Column("full_hash", LargeBinary, nullable=False),
    Column("declared_at", DateTime(timezone=True)),
    Column("declared_source", Text),
    Column("snapshot_id", BigInteger),
    _run_key(),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    ForeignKeyConstraint(
        ["snapshot_id", "workspace_id"], [page_snapshots.c.id, page_snapshots.c.workspace_id]
    ),
    schema="seo",
)

page_history_runs = Table(
    "page_history_runs",
    metadata,
    Column("run_id", Uuid, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("pages_checked", Integer, nullable=False),
    Column("pages_main_changed", Integer, nullable=False),
    Column("pages_site_wide", Integer, nullable=False),
    Column("site_wide", Boolean, nullable=False),
    Column("declared_unreliable", Boolean, nullable=False),
    _run_key(),
    schema="seo",
)

page_google_crawl = Table(
    "page_google_crawl",
    metadata,
    Column("project_id", Uuid, primary_key=True),
    Column("url_id", BigInteger, ForeignKey(urls.c.id), primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("last_crawl_time", DateTime(timezone=True)),
    Column("coverage_state", Text),
    Column("inspected_at", DateTime(timezone=True), nullable=False),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="seo",
)

footprint_reads = Table(
    "footprint_reads",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("source", Text, nullable=False, server_default=FetchedValue()),
    Column("trigger", Text, nullable=False),
    Column("state", Text, nullable=False, server_default=FetchedValue()),
    Column("site_domain", Text, nullable=False),
    Column("location_code", Integer, nullable=False),
    Column("language_code", Text, nullable=False),
    Column("requested_by", Uuid, ForeignKey(users.c.id)),
    Column("estimate_usd", Numeric(14, 6), nullable=False),
    Column("cost_usd", Numeric(14, 6)),
    Column("failure_kind", Text),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    Column("submitted_at", DateTime(timezone=True)),
    Column("finished_at", DateTime(timezone=True)),
    UniqueConstraint("id", "workspace_id"),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="ai",
)

footprint_totals = Table(
    "footprint_totals",
    metadata,
    Column("read_id", Uuid, primary_key=True),
    Column("platform", Text, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("market_location", Integer, nullable=False),
    Column("market_language", Text, nullable=False),
    Column("answers_total", Integer, nullable=False),
    Column("volume_total", BigInteger, nullable=False),
    Column("responses_in_market", BigInteger),
    Column("domains_total", Integer),
    Column("answers_stored", Integer, nullable=False),
    ForeignKeyConstraint(
        ["read_id", "workspace_id"],
        [footprint_reads.c.id, footprint_reads.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="ai",
)

footprint_answers = Table(
    "footprint_answers",
    metadata,
    _id(),
    Column("read_id", Uuid, nullable=False),
    Column("workspace_id", Uuid, nullable=False),
    Column("platform", Text, nullable=False),
    Column("provider_key", Text, nullable=False),
    Column("question", Text, nullable=False),
    Column("answer_excerpt", Text, nullable=False, server_default=FetchedValue()),
    Column("ai_search_volume", Integer, nullable=False, server_default=FetchedValue()),
    Column("first_seen", Date),
    Column("last_seen", Date),
    Column("sources", JSONB, nullable=False, server_default=FetchedValue()),
    # None is SQL NULL, never the JSON value null.
    Column("fan_out", JSONB(none_as_null=True)),
    UniqueConstraint("read_id", "platform", "provider_key"),
    ForeignKeyConstraint(
        ["read_id", "workspace_id"],
        [footprint_reads.c.id, footprint_reads.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="ai",
)

footprint_history = Table(
    "footprint_history",
    metadata,
    Column("read_id", Uuid, primary_key=True),
    Column("platform", Text, primary_key=True),
    Column("year", SmallInteger, primary_key=True),
    Column("month", SmallInteger, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("answers", Integer, nullable=False),
    Column("volume", BigInteger, nullable=False),
    ForeignKeyConstraint(
        ["read_id", "workspace_id"],
        [footprint_reads.c.id, footprint_reads.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="ai",
)

footprint_competitors = Table(
    "footprint_competitors",
    metadata,
    Column("read_id", Uuid, primary_key=True),
    Column("platform", Text, primary_key=True),
    Column("domain", Text, primary_key=True),
    Column("workspace_id", Uuid, nullable=False),
    Column("answers", Integer, nullable=False),
    Column("volume", BigInteger, nullable=False),
    ForeignKeyConstraint(
        ["read_id", "workspace_id"],
        [footprint_reads.c.id, footprint_reads.c.workspace_id],
        ondelete="CASCADE",
    ),
    schema="ai",
)

footprint_brands = Table(
    "footprint_brands",
    metadata,
    _id(),
    Column("workspace_id", Uuid, nullable=False),
    Column("project_id", Uuid, nullable=False),
    Column("domain", Text, nullable=False),
    Column("added_by", Uuid, ForeignKey(users.c.id)),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=FetchedValue()),
    Column("removed_at", DateTime(timezone=True)),
    UniqueConstraint("project_id", "domain"),
    ForeignKeyConstraint(
        ["project_id", "workspace_id"], [projects.c.id, projects.c.workspace_id], ondelete="CASCADE"
    ),
    schema="ai",
)
