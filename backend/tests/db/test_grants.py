"""What each runtime role may do to each table (docs/26-testing-quality.md: DB-GRANT-01).

Table, column, sequence, function and schema privileges are read back from the catalog, for our
roles and for PUBLIC, so a revision cannot widen a grant without this file changing with it.
"""

from dataclasses import dataclass, field

import asyncpg
import pytest

from tests.conftest import PostgresServer
from tests.db.support import SCHEMAS, connection, scoped


@dataclass(frozen=True)
class Access:
    """Table-wide privileges, and privileges granted on named columns only."""

    table: frozenset[str] = frozenset()
    columns: dict[str, frozenset[str]] = field(default_factory=dict)


def access(table: str = "", **columns: tuple[str, ...]) -> Access:
    return Access(
        frozenset(filter(None, table.split(", "))),
        {privilege: frozenset(names) for privilege, names in columns.items()},
    )


NONE = access()
READ = access("SELECT")
CRUD = access("SELECT, INSERT, UPDATE, DELETE")
AUDIT_COLUMNS = (
    "workspace_id",
    "actor_type",
    "actor_id",
    "action",
    "target_type",
    "target_id",
    "before",
    "after",
    "ip",
    "user_agent",
    "request_id",
)

# The columns the crawl worker may change (migration 0025), copied here on purpose: the test
# states the contract.
RUN_WORKER_UPDATE = (
    "state",
    "provider_task_id",
    "pages_found",
    "pages_crawled",
    "sitemap_pages",
    "estimated_cost_usd",
    "cost_usd",
    "stop_reason",
    "error_code",
    "error_message",
    "ingest_phase",
    "ingest_token",
    "ingest_offset",
    "ingest_failures",
    "start_url_id",
    "equity_lost_to_errors",
    "equity_p25",
    "links_stored",
    "links_dropped_at",
    "tier_flow_stale",
    "submitted_at",
    "crawled_at",
    "finished_at",
    # Migration 0027: the second job, `crawl_enrich`.
    "previous_run_id",
    "enrich_state",
    "enrich_phase",
    "enrich_failures",
    "enrich_offset",
    # Migration 0028: whether the link diff ran.
    "links_compared",
    # Migration 0030: pages that refused the crawler.
    "pages_blocked",
    # Migration 0032: when the crawl last read a new page.
    "progress_at",
    # Migration 0037: pages that are variants of another crawled page.
    "pages_variant",
    # Migration 0048: the HTML reader's version and the crawl's pages with few links.
    "html_reader_version",
    "pages_links_suspect",
)
PAGE_WORKER_UPDATE = (
    "is_indexable",
    "non_indexable_reason",
    "links_state",
    "click_depth",
    "depth_without_auto",
    "equity_share",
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
    "top_anchor",
    "is_orphan",
    "is_editorial_orphan",
    "deep_only_through_auto",
    # Migration 0026: the canonical read from a page's own HTML at ingest.
    "canonical_url_id",
    # Migration 0027: editorial anchor counts that drive a flag.
    "editorial_anchors",
    "generic_anchors",
    # Migration 0037: the canonical page a variant folds into.
    "variant_of_url_id",
    # Migration 0047: what a page's HTML says, and how long the page took to answer.
    "facts_read",
    "meta_description",
    "h1_count",
    "word_count",
    "text_hash",
    "images_without_alt",
    "og_complete",
    "jsonld_errors",
    "hreflang_errors",
    "http_resources",
    "response_ms",
    # Migration 0048: the links in a page's HTML against the links read from it.
    "html_anchors",
    "links_read",
    "links_suspect",
)

URL_COLUMNS = ("url_hash", "canonical_url", "domain_id", "path", "canonicalizer_version")
KEYWORD_COLUMNS = ("workspace_id", "text", "normalized_text", "language_code")

# table or view: (app_api, app_worker). Every one in the six schemas must appear here.
MATRIX: dict[str, tuple[Access, Access]] = {
    "auth.users": (
        access(
            "SELECT",
            INSERT=("email", "name", "image", "password_hash"),
            UPDATE=("name", "image", "password_hash", "email_verified_at", "updated_at"),
        ),
        access(SELECT=("id", "email", "name", "disabled_at")),
    ),
    "auth.sessions": (
        access(
            "SELECT, INSERT",
            UPDATE=("state", "fresh_until", "idle_expires_at", "revoked_at", "last_seen_at"),
        ),
        NONE,
    ),
    "auth.verification_tokens": (access("SELECT, INSERT", UPDATE=("consumed_at",)), NONE),
    "auth.totp_secrets": (
        access(
            "SELECT, INSERT, DELETE",
            UPDATE=("secret_encrypted", "confirmed_at", "last_used_step", "recovery_code_hashes"),
        ),
        NONE,
    ),
    "auth.workspaces": (access("SELECT, INSERT, UPDATE"), READ),
    "auth.memberships": (access("SELECT, INSERT, DELETE", UPDATE=("role", "project_ids")), READ),
    "auth.invitations": (
        access("SELECT, INSERT", UPDATE=("status", "responded_at", "token_hash", "expires_at")),
        access(
            SELECT=(
                "id",
                "workspace_id",
                "email",
                "role",
                "project_ids",
                "status",
                "invited_by",
                "expires_at",
                "responded_at",
                "created_at",
            )
        ),
    ),
    "auth.api_keys": (READ, NONE),
    "core.projects": (
        access("SELECT, INSERT, UPDATE"),
        access("SELECT", UPDATE=("data_version", "collection_anchor_day")),
    ),
    "core.workspace_quotas": (access("SELECT, INSERT, UPDATE"), READ),
    # Global dictionaries: the API adds a host's row when an entity or project names it, but
    # never its classification; the worker keeps the locations.
    "core.domain_categories": (READ, NONE),
    "core.domains": (
        access("SELECT", INSERT=("host", "registrable_domain", "public_suffix", "is_ip")),
        # Imports add the hosts of target URLs.
        access("SELECT", INSERT=("host", "registrable_domain", "public_suffix", "is_ip")),
    ),
    "core.urls": (
        access("SELECT", INSERT=URL_COLUMNS),
        access("SELECT", INSERT=URL_COLUMNS),
    ),
    "core.locations": (READ, access("SELECT, INSERT, UPDATE")),
    "core.provider_location_map": (READ, access("SELECT, INSERT, UPDATE")),
    # Rank ingest resolves a SERP against the entities of the project (migration 0013); AI
    # extraction matches their aliases (migration 0018).
    "core.entities": (CRUD, READ),
    "core.entity_aliases": (CRUD, READ),
    "core.entity_domains": (access("SELECT, INSERT, DELETE"), READ),
    "core.project_entities": (access("SELECT, INSERT, UPDATE"), READ),
    # Imports file keywords under terms, creating the missing ones.
    "core.taxonomy_vocabularies": (CRUD, READ),
    "core.taxonomy_terms": (CRUD, access("SELECT, INSERT")),
    # The API may change a layout's document, never its owner, screen or workspace.
    "core.layouts": (
        access(
            "SELECT, INSERT, DELETE",
            UPDATE=("document", "schema_version", "updated_by", "updated_at"),
        ),
        NONE,
    ),
    "seo.keywords": (
        access("SELECT", INSERT=KEYWORD_COLUMNS),
        access("SELECT", INSERT=KEYWORD_COLUMNS),
    ),
    "seo.tracked_keywords": (
        access(
            "SELECT, INSERT",
            UPDATE=(
                "config_version",
                "depth_profile",
                "target_url_id",
                "intent",
                "intent_source",
                "funnel_stage",
                "priority",
                "business_value",
                "frequency",
                "schedule_id",
                "is_active",
                "updated_at",
                "deleted_at",
            ),
        ),
        # Metrics ingest files the provider's intent (migration 0014).
        access(
            "SELECT, INSERT",
            UPDATE=(
                "is_active",
                "updated_at",
                "deleted_at",
                "schedule_id",
                "intent",
                "intent_source",
            ),
        ),
    ),
    "seo.tracked_keyword_config_history": (
        access("SELECT, INSERT", UPDATE=("valid_to",)),
        access("SELECT, INSERT"),
    ),
    "seo.keyword_groups": (CRUD, access("SELECT, INSERT")),
    "seo.keyword_group_members": (access("SELECT, INSERT, DELETE"), access("SELECT, INSERT")),
    # The worker takes a term from a keyword an import brings back (migration 0012).
    "seo.tracked_keyword_terms": (
        access("SELECT, INSERT, DELETE"),
        access("SELECT, INSERT, DELETE"),
    ),
    "seo.tracked_keyword_competitors": (access("SELECT, INSERT, DELETE"), READ),
    "seo.keyword_metric_snapshots": (READ, access("SELECT, INSERT")),
    "seo.keyword_metrics_current": (READ, access("SELECT, INSERT, UPDATE")),
    "seo.keyword_imports": (
        access(
            "SELECT, INSERT",
            UPDATE=("column_mapping", "defaults", "status", "duplicate_action", "finished_at"),
        ),
        access(
            "SELECT", UPDATE=("column_mapping", "status", "counts", "error_code", "finished_at")
        ),
    ),
    "seo.keyword_import_rows": (
        access("SELECT", UPDATE=("action",)),
        access(
            "SELECT, INSERT, DELETE",
            UPDATE=("result", "tracked_keyword_id", "write_error_code"),
        ),
    ),
    # Rank collection (migration 0013): the worker writes what it observes and never changes
    # it; the state is changed in named columns, and the current results are replaced.
    "seo.serp_feature_types": (READ, access("SELECT, INSERT")),
    "seo.serp_snapshots": (READ, access("SELECT, INSERT")),
    "seo.serp_features": (READ, access("SELECT, INSERT")),
    "seo.domain_rank_observations": (READ, access("SELECT, INSERT")),
    "seo.rank_events": (READ, access("SELECT, INSERT")),
    "seo.tracked_keyword_state": (
        READ,
        access(
            "SELECT, INSERT",
            UPDATE=(
                "last_snapshot_id",
                "last_observed_at",
                "current_rank",
                "current_absolute_rank",
                "current_url_id",
                "previous_rank",
                "previous_observed_at",
                "previous_depth_requested",
                "rank_change",
                "best_rank",
                "best_rank_at",
                "worst_rank",
                "first_ranked_at",
                "feature_types_present",
                "owned_feature_types",
                "has_ai_overview",
                "cited_in_ai_overview",
                "aio_state",
                "aio_citation_position",
                "aio_observation_id",
                "aio_observed_at",
                "current_depth_requested",
                "target_url_match",
                "url_changed_at",
                "consecutive_failures",
                "consecutive_beyond",
                "last_ranked_rank",
                "is_stale",
                "updated_at",
            ),
        ),
    ),
    "seo.serp_current_results": (READ, access("SELECT, INSERT, DELETE")),
    # A view read with the reader's rights (see the view test below).
    "core.project_domain_roles": (READ, READ),
    "ops.alembic_version": (READ, READ),
    "ops.budgets": (CRUD, READ),
    "ops.providers": (READ, READ),
    "ops.provider_price_book": (READ, access("SELECT, INSERT, UPDATE")),
    "ops.component_versions": (READ, READ),
    "ops.partitioned_tables": (NONE, NONE),
    # The worker creates a project's keyword metrics schedule when an import adds its first
    # tracked keyword.
    # Deleting a schedule sets `deleted_at`, so its runs keep naming it.
    "ops.schedules": (
        access("SELECT, INSERT, UPDATE"),
        access("SELECT, INSERT", UPDATE=("next_run_at", "last_run_id")),
    ),
    "ops.collection_runs": (
        access(
            "SELECT",
            INSERT=(
                "workspace_id",
                "project_id",
                "schedule_id",
                "workload",
                "window_start",
                "window_end",
                "trigger",
                "status",
                "created_by_type",
                "created_by_id",
                "origin_request_id",
                "estimated_cost_usd",
                "config_snapshot",
            ),
            UPDATE=("status", "status_reason", "completed_at"),
        ),
        access(
            "SELECT, INSERT",
            UPDATE=(
                "status",
                "status_reason",
                "blocked_by_budget_id",
                "tasks_total",
                "tasks_succeeded",
                "tasks_failed",
                "estimated_cost_usd",
                "actual_cost_usd",
                "completed_at",
                # A manual run's window and configuration, set when it is planned.
                "window_start",
                "window_end",
                "config_snapshot",
            ),
        ),
    ),
    "ops.collection_tasks": (
        READ,
        access(
            "SELECT, INSERT",
            UPDATE=(
                "provider_task_id",
                "scheduled_for",
                "status",
                "dispatched_at",
                "attempts",
                "next_attempt_at",
                "submitted_at",
                "ready_at",
                "completed_at",
                "raw_payload_id",
                "ready_source",
                "result_meta",
                "cost_usd",
                "last_error_code",
                "last_error_message",
            ),
        ),
    ),
    "ops.raw_payloads": (NONE, access("SELECT, INSERT", UPDATE=("expires_at",))),
    # Migration 0034: the API records the cost of a screenshot a person captured.
    "ops.provider_cost_events": (access("SELECT, INSERT"), access("SELECT, INSERT")),
    # Migration 0035: the API manages rules and acknowledges alerts; the worker raises them.
    "ops.alert_rules": (
        access(
            "SELECT, INSERT, DELETE", UPDATE=("name", "scope", "params", "is_active", "updated_at")
        ),
        READ,
    ),
    "ops.alert_events": (
        access("SELECT", UPDATE=("acknowledged_by", "acknowledged_at")),
        access("SELECT, INSERT"),
    ),
    "ops.alert_cursors": (
        READ,
        access(
            "SELECT, INSERT",
            UPDATE=("last_completed_at", "last_rank_event_id", "updated_at"),
        ),
    ),
    "ops.cost_daily": (
        READ,
        access("SELECT, INSERT", UPDATE=("request_count", "cost_usd", "subjects")),
    ),
    "ops.audit_logs": (
        access("SELECT", INSERT=AUDIT_COLUMNS),
        access("SELECT", INSERT=AUDIT_COLUMNS),
    ),
    # Connecting Search Console (migration 0015). The API makes and deletes a secret and never
    # changes one; the worker reads it to refresh a token.
    "ops.secrets": (access("SELECT, INSERT, DELETE"), READ),
    "fp.connections": (
        access(
            "SELECT, INSERT",
            UPDATE=(
                "subject_label",
                "credential_ref",
                "scopes",
                "status",
                "connected_by",
                "connected_at",
                "last_refresh_at",
                "last_error_code",
            ),
        ),
        access("SELECT", UPDATE=("status", "last_refresh_at", "last_error_code")),
    ),
    "fp.integrations": (
        access(
            "SELECT, INSERT",
            UPDATE=(
                "external_account",
                "connection_id",
                "scopes",
                "status",
                "last_error",
                "sync_requested_at",
            ),
        ),
        access(
            "SELECT",
            UPDATE=("status", "last_success_at", "last_error", "backfill_state", "last_attempt_at"),
        ),
    ),
    "fp.gsc_queries": (READ, access("SELECT, INSERT", UPDATE=("matched_keyword_ids",))),
    # The worker replaces a day of numbers: a DELETE and an INSERT (docs/18 section 4.4).
    "fp.gsc_search_analytics": (READ, access("SELECT, INSERT, DELETE")),
    # AI prompt tracking (migration 0018): the API keeps prompts and engines, the worker writes
    # answers and what extraction found in them and never changes them; each reads the other's.
    "ai.engines": (READ, READ),
    "ai.project_engines": (
        access("SELECT, INSERT, DELETE", UPDATE=("location_ids", "is_enabled", "provider_params")),
        READ,
    ),
    "ai.prompts": (
        access(
            "SELECT, INSERT",
            UPDATE=(
                "intent",
                "funnel_stage",
                "is_branded",
                "prompt_type",
                "prompt_type_source",
                "is_branded_source",
                "importance",
                "is_active",
                "updated_at",
            ),
        ),
        READ,
    ),
    "ai.prompt_versions": (access("SELECT, INSERT"), READ),
    # Migration 0035: alert evaluation narrows a rule to the prompts of a group.
    "ai.prompt_terms": (access("SELECT, INSERT, DELETE"), READ),
    "ai.derivations": (READ, access("SELECT, INSERT")),
    "ai.observations": (READ, access("SELECT, INSERT")),
    "ai.citations": (READ, access("SELECT, INSERT")),
    "ai.retrieval_results": (READ, access("SELECT, INSERT")),
    "ai.entity_mentions": (READ, access("SELECT, INSERT")),
    "ai.observation_brands": (READ, access("SELECT, INSERT")),
    "ai.observation_facts": (READ, access("SELECT, INSERT")),
    # Migration 0033: the API stores a screenshot a person asked for; it is never replaced.
    "ai.observation_screenshots": (access("SELECT, INSERT"), NONE),
    "core.page_tier_levels": (
        access("SELECT, INSERT, DELETE", UPDATE=("position", "name", "description", "updated_at")),
        READ,
    ),
    "core.tier_rules": (
        access("SELECT, INSERT, DELETE", UPDATE=("position", "match_type", "value", "tier_id")),
        READ,
    ),
    "core.project_pages": (
        access(
            "SELECT, INSERT, DELETE",
            UPDATE=("tier_id", "tier_source", "rule_id", "set_by", "set_at"),
        ),
        access("SELECT, INSERT, DELETE", UPDATE=("tier_id", "tier_source", "rule_id", "set_at")),
    ),
    "core.page_terms": (access("SELECT, INSERT, DELETE"), NONE),
    # Migrations 0042 and 0043: the API adds a note, changes its body and mentions and marks it
    # deleted; nobody deletes.
    "core.page_notes": (
        access(
            "SELECT, INSERT",
            UPDATE=("body", "mentions", "edited_at", "deleted_at", "deleted_by"),
        ),
        NONE,
    ),
    # Migration 0044: a file is added, attached once and marked removed; nobody deletes.
    "core.page_note_attachments": (
        access("SELECT, INSERT", UPDATE=("note_id", "removed_at")),
        NONE,
    ),
    # Migration 0057: as the page notes; nobody deletes.
    "core.keyword_notes": (
        access(
            "SELECT, INSERT",
            UPDATE=("body", "mentions", "edited_at", "deleted_at", "deleted_by"),
        ),
        NONE,
    ),
    # Migration 0061: files on keyword notes, and notes on a prompt with their files; the same
    # grants as the page notes, and nobody deletes.
    "core.keyword_note_attachments": (
        access("SELECT, INSERT", UPDATE=("note_id", "removed_at")),
        NONE,
    ),
    "core.prompt_notes": (
        access(
            "SELECT, INSERT",
            UPDATE=("body", "mentions", "edited_at", "deleted_at", "deleted_by"),
        ),
        NONE,
    ),
    "core.prompt_note_attachments": (
        access("SELECT, INSERT", UPDATE=("note_id", "removed_at")),
        NONE,
    ),
    "seo.crawl_runs": (
        access(
            "SELECT, INSERT",
            UPDATE=("state", "cancel_requested", "error_code", "finished_at", "tier_flow_stale"),
        ),
        access("SELECT, INSERT", UPDATE=RUN_WORKER_UPDATE),
    ),
    "seo.crawl_pages": (READ, access("SELECT, INSERT", UPDATE=PAGE_WORKER_UPDATE)),
    "seo.crawl_links": (
        READ,
        access(
            "SELECT, INSERT, DELETE",
            # Migration 0037: a link to a variant is re-pointed at its canonical page.
            UPDATE=("placement", "scope", "target_url_id", "folded_from_url_id", "ignored"),
        ),
    ),
    "seo.crawl_tier_flow": (access("SELECT, INSERT, DELETE"), access("SELECT, INSERT, DELETE")),
    "seo.crawl_tier_stats": (access("SELECT, INSERT, DELETE"), access("SELECT, INSERT, DELETE")),
    # Migration 0027: what changed between crawls, written by `crawl_enrich`, read by the API.
    "seo.crawl_link_changes": (READ, access("SELECT, INSERT, DELETE")),
    "seo.crawl_page_changes": (READ, access("SELECT, INSERT, DELETE")),
    "seo.page_snapshots": (READ, access("SELECT, INSERT")),
    "seo.page_checks": (READ, access("SELECT, INSERT")),
    "seo.page_history_runs": (READ, access("SELECT, INSERT, UPDATE")),
    "seo.page_google_crawl": (READ, access("SELECT, INSERT, UPDATE")),
    "seo.crawl_alerts": (READ, access("SELECT, INSERT, DELETE")),
    "seo.crawl_mentions": (READ, access("SELECT, INSERT, DELETE")),
    # The people's decisions: the API alone writes them.
    "core.link_opportunity_decisions": (
        access("SELECT, INSERT, DELETE", UPDATE=("status", "decided_by", "decided_at")),
        NONE,
    ),
    "core.tier_suggestion_dismissals": (access("SELECT, INSERT, DELETE"), NONE),
    # Migration 0029: the API makes and revokes shares; a revoke is the only update.
    "core.client_summary_shares": (
        access("SELECT, INSERT", UPDATE=("revoked_at", "revoked_by")),
        NONE,
    ),
    # Migration 0036: the API or the digest job makes report links; a revoke is the only update.
    "core.ai_report_shares": (
        access("SELECT, INSERT", UPDATE=("revoked_at", "revoked_by")),
        access("SELECT, INSERT"),
    ),
    "core.ai_report_schedules": (
        access(
            "SELECT, INSERT, DELETE",
            UPDATE=("frequency", "recipients", "paused", "next_run_at"),
        ),
        access("SELECT", UPDATE=("last_sent_at", "last_error")),
    ),
    # Migration 0038: the API makes and removes links and changes which is primary or accepted;
    # the worker reads them to know whose metrics to collect.
    "core.keyword_prompt_links": (
        access("SELECT, INSERT, DELETE", UPDATE=("is_primary", "status")),
        READ,
    ),
    # Page totals from Search Console, replaced by the worker a day at a time (migration 0045: the
    # API stores a page's history it fetched on demand; both roles may correct a row).
    "fp.gsc_page_daily": (
        access("SELECT, INSERT, UPDATE"),
        access("SELECT, INSERT, UPDATE, DELETE"),
    ),
    # Migration 0045: page search detail. The worker learns the address forms; the API and the
    # worker both store (INSERT ... ON CONFLICT DO UPDATE needs UPDATE) and prune what a page
    # fetch brings; the API tracks and untracks pages.
    "fp.gsc_page_forms": (READ, access("SELECT, INSERT, UPDATE")),
    "fp.gsc_page_fetches": (CRUD, CRUD),
    "fp.gsc_page_breakdown": (CRUD, CRUD),
    "core.tracked_pages": (access("SELECT, INSERT, DELETE"), READ),
    # Migration 0041: the referrer rules are global and read only; the worker replaces the
    # classified AI referral numbers a window at a time.
    "fp.ai_referrer_rules": (READ, READ),
    "fp.ai_referral_daily": (READ, access("SELECT, INSERT, DELETE")),
    # Migration 0051: GA4 traffic per channel and day, replaced a window at a time by the worker.
    "fp.ga4_traffic_daily": (READ, access("SELECT, INSERT, DELETE")),
    # Migration 0052: the API queues a manual read and adds brands; the worker stores the read.
    "ai.footprint_reads": (access("SELECT, INSERT"), access("SELECT, INSERT, UPDATE")),
    "ai.footprint_totals": (READ, CRUD),
    "ai.footprint_answers": (READ, CRUD),
    "ai.footprint_history": (READ, CRUD),
    "ai.footprint_competitors": (READ, CRUD),
    "ai.footprint_brands": (access("SELECT, INSERT, UPDATE"), READ),
}

_TABLES = """
    SELECT c.oid::regclass::text AS name FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ANY($1) AND c.relkind IN ('r', 'p', 'v', 'm') AND NOT c.relispartition
"""
_TABLE_GRANTS = """
    SELECT c.oid::regclass::text AS name, pg_get_userbyid(acl.grantee) AS grantee,
           acl.privilege_type AS privilege
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace,
         LATERAL aclexplode(c.relacl) AS acl
    WHERE n.nspname = ANY($1) AND c.relkind IN ('r', 'p', 'v', 'm') AND NOT c.relispartition
"""
_COLUMN_GRANTS = """
    SELECT c.oid::regclass::text AS name, a.attname AS column_name,
           pg_get_userbyid(acl.grantee) AS grantee, acl.privilege_type AS privilege
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped,
         LATERAL aclexplode(a.attacl) AS acl
    WHERE n.nspname = ANY($1) AND c.relkind IN ('r', 'p', 'v', 'm') AND NOT c.relispartition
"""
ROLES = ("app_api", "app_worker")


async def test_the_grant_matrix_is_exactly_what_the_catalog_holds(migrated: PostgresServer) -> None:
    async with connection(migrated) as db:
        tables = [row["name"] for row in await db.fetch(_TABLES, SCHEMAS)]
        table_grants = await db.fetch(_TABLE_GRANTS, SCHEMAS)
        column_grants = await db.fetch(_COLUMN_GRANTS, SCHEMAS)

    table_level: dict[tuple[str, str], set[str]] = {}
    for row in table_grants:
        table_level.setdefault((row["name"], row["grantee"]), set()).add(row["privilege"])
    column_level: dict[tuple[str, str], dict[str, set[str]]] = {}
    for row in column_grants:
        by_privilege = column_level.setdefault((row["name"], row["grantee"]), {})
        by_privilege.setdefault(row["privilege"], set()).add(row["column_name"])

    def found(table: str, role: str) -> Access:
        return Access(
            frozenset(table_level.get((table, role), set())),
            {p: frozenset(c) for p, c in column_level.get((table, role), {}).items()},
        )

    assert {table: tuple(found(table, role) for role in ROLES) for table in tables} == MATRIX


async def test_no_table_or_column_is_granted_to_public_or_to_a_role_that_is_not_ours(
    migrated: PostgresServer,
) -> None:
    """PUBLIC shows up here as a grantee that is not one of the three names."""
    async with connection(migrated) as db:
        tables = await db.fetch(_TABLE_GRANTS, SCHEMAS)
        columns = await db.fetch(_COLUMN_GRANTS, SCHEMAS)
    assert {row["grantee"] for row in tables} <= {"migrator", "app_api", "app_worker"}
    assert {row["grantee"] for row in columns} <= {"app_api", "app_worker"}


async def test_views_a_runtime_role_reads_apply_the_readers_policies(
    migrated: PostgresServer,
) -> None:
    """A view runs with its owner's rights unless it says otherwise, and the owner is not
    subject to row-level security; a materialized view cannot have row-level security at all.
    Either, readable by a runtime role, would show it every workspace's rows."""
    async with connection(migrated) as db:
        rows = await db.fetch(
            "SELECT c.oid::regclass::text AS name, c.relkind AS kind, "
            "coalesce('security_invoker=true' = ANY(c.reloptions), false) AS invoker, "
            "has_table_privilege('app_api', c.oid, 'SELECT') AS api, "
            "has_table_privilege('app_worker', c.oid, 'SELECT') AS worker "
            "FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
            "WHERE n.nspname = ANY($1) AND c.relkind IN ('v', 'm')",
            SCHEMAS,
        )
    readable = [row for row in rows if row["api"] or row["worker"]]
    assert [row["name"] for row in readable if row["kind"] == "m"] == []
    assert [row["name"] for row in readable if not row["invoker"]] == []
    assert "core.project_domain_roles" in {row["name"] for row in readable}


async def test_partitions_and_sequences_carry_no_grants(migrated: PostgresServer) -> None:
    """Rows are reached through the parent table; identity values come from the column default.

    A grant on a partition, table-wide or on a column, would be a way around the parent's policy:
    row-level security is not enabled on the partitions themselves.
    """
    async with connection(migrated) as db:
        granted = await db.fetch(
            "SELECT c.oid::regclass::text AS name FROM pg_class c "
            "JOIN pg_namespace n ON n.oid = c.relnamespace "
            "WHERE n.nspname = ANY($1) AND (c.relispartition OR c.relkind = 'S') "
            "AND (c.relacl IS NOT NULL OR EXISTS ("
            "SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attacl IS NOT NULL))",
            SCHEMAS,
        )
        sequences = await db.fetchval(
            "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
            "WHERE n.nspname = ANY($1) AND c.relkind = 'S'",
            SCHEMAS,
        )
    assert [row["name"] for row in granted] == []
    assert sequences > 0, "the check must have something to look at"


# function: the runtime roles that may call it, whether through their own grant or through PUBLIC.
FUNCTIONS: dict[str, frozenset[str]] = {
    # A trigger (migration 0052): fired by inserts, called by no role.
    "ai.footprint_brands_limit()": frozenset(),
    "auth.current_workspace_id()": frozenset(ROLES),
    "auth.current_user_id()": frozenset(ROLES),
    "auth.invitation_by_token(bytea)": frozenset({"app_api"}),
    "core.client_summary_share_by_token(bytea)": frozenset({"app_api"}),
    "core.ai_report_share_by_token(bytea)": frozenset({"app_api"}),
    "core.ai_report_schedules_claim_due(timestamp with time zone,integer)": frozenset(
        {"app_worker"}
    ),
    # The raw payload of a snapshot of the current workspace (review log F8).
    "seo.serp_snapshot_raw(bigint)": frozenset({"app_api"}),
    # The raw payload of an answer of the current workspace (migration 0018).
    "ai.observation_raw(bigint)": frozenset({"app_api"}),
    "ops.maintain_partitions()": frozenset({"app_worker"}),
    # A crawl's link partition (migration 0025).
    "seo.add_crawl_links_partition(uuid)": frozenset({"app_worker"}),
    "seo.drop_crawl_links_partition(uuid)": frozenset({"app_worker"}),
    "ops.ensure_monthly_partitions(regclass,integer,integer,boolean)": frozenset(),
    "ops.record_auth_event(text,uuid,text,text,inet,text,text,jsonb)": frozenset({"app_api"}),
}
# Only the two functions that read a setting are open to everyone.
PUBLIC_FUNCTIONS = {"auth.current_workspace_id()", "auth.current_user_id()"}


async def test_each_function_can_be_called_by_exactly_the_roles_that_need_it(
    migrated: PostgresServer,
) -> None:
    async with connection(migrated) as db:
        rows = await db.fetch(
            "SELECT p.oid::regprocedure::text AS name, "
            "has_function_privilege('app_api', p.oid, 'EXECUTE') AS app_api, "
            "has_function_privilege('app_worker', p.oid, 'EXECUTE') AS app_worker, "
            "has_function_privilege('public', p.oid, 'EXECUTE') AS public "
            "FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace "
            "WHERE n.nspname = ANY($1)",
            SCHEMAS,
        )
    callers = {row["name"]: frozenset(role for role in ROLES if row[role]) for row in rows}
    assert callers == FUNCTIONS
    assert {row["name"] for row in rows if row["public"]} == PUBLIC_FUNCTIONS


async def test_runtime_roles_may_use_the_schemas_and_create_nothing_in_them(
    migrated: PostgresServer,
) -> None:
    async with connection(migrated) as db:
        rows = await db.fetch(
            "SELECT n.nspname AS schema, r.rolname AS role, "
            "has_schema_privilege(r.rolname, n.oid, 'USAGE') AS usage, "
            "has_schema_privilege(r.rolname, n.oid, 'CREATE') AS creates "
            "FROM pg_namespace n CROSS JOIN pg_roles r "
            "WHERE n.nspname = ANY($1 || ARRAY['public']) AND r.rolname = ANY($2)",
            SCHEMAS,
            list(ROLES),
        )
    assert len(rows) == (len(SCHEMAS) + 1) * len(ROLES)
    assert {(row["schema"], row["role"]) for row in rows if row["creates"]} == set()
    assert {row["schema"] for row in rows if row["usage"]} >= set(SCHEMAS)


async def test_no_runtime_role_holds_truncate_references_or_trigger(
    migrated: PostgresServer,
) -> None:
    async with connection(migrated) as db:
        rows = await db.fetch(_TABLE_GRANTS, SCHEMAS)
    dangerous = {
        (row["name"], row["grantee"], row["privilege"])
        for row in rows
        if row["grantee"] in ROLES and row["privilege"] in ("TRUNCATE", "REFERENCES", "TRIGGER")
    }
    assert dangerous == set()


@pytest.mark.parametrize("role", ROLES)
@pytest.mark.parametrize(
    "statement",
    [
        "CREATE TABLE core.intruder (id int)",
        "CREATE SCHEMA intruder",
        "CREATE TEMP TABLE intruder (id int)",
        "ALTER TABLE core.projects ADD COLUMN intruder int",
        "DROP TABLE core.projects",
        "TRUNCATE core.projects",
        "ALTER TABLE core.projects DISABLE ROW LEVEL SECURITY",
        "DROP POLICY tenant_isolation ON core.projects",
        "CREATE EXTENSION hstore",
        "CREATE FUNCTION core.intruder() RETURNS int LANGUAGE sql RETURN 1",
        "CREATE TABLE public.intruder (id int)",
        "SET ROLE migrator",
        "SET SESSION AUTHORIZATION migrator",
    ],
)
async def test_no_runtime_role_can_change_the_schema_or_become_another_role(
    migrated: PostgresServer, role: str, statement: str
) -> None:
    """DB-GRANT-01."""
    async with scoped(migrated, role) as db:
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await db.execute(statement)
