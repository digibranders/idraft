"""Operator commands, run by hand on the host: `python -m idraft.cli <command>`.

`create-operator` makes the first account. Registration is by invitation, and an invitation needs
someone to send it, so the first person comes in this way. It connects as `migrator`: the API's
own database role cannot make anyone a platform operator (docs/04-data-model.md section 13.1).

`seed-eventus` makes the Eventus Security AI prompt tracking project in a development database
from `fixtures/ai-prompts/eventus-security.json`, as the API's role and a workspace owner. It
refuses to run anywhere but a developer's machine (docs/ops/dev-eventus-seed.md).

`ai-quality` prints the AI quality checks of one UTC day (docs/25-observability.md section 9). It
connects as `migrator` too, reads across workspaces and writes nothing.

`backfill-prompt-intent` gives every live prompt whose intent is `unknown` the intent and funnel
stage its wording rule gives (`idraft.ai.intent`). It connects as `migrator`, and a second run
changes nothing.

`link-prompt-keywords` links every live prompt that has no keyword link to the keyword of its
project that shares the most words with it and has a search volume, else to a short phrase of 2 or
3 words (`idraft.ai.keyword_phrase.pick_keyword`), making the keyword when the workspace has none.
The keyword is not tracked, so it costs no rank checks. With `--relink` it first replaces the
`generated` links whose keyword has no volume (never a link a person made) and deletes the
keywords that leaves unused. With `--queue-metrics` it also queues one keyword metrics run
a project for the linked keywords that have no metrics yet (about 0.0004 USD a keyword, paid when
the worker plans the run). It connects as `migrator`, and a second run links nothing new.

`rederive-facts --project UUID` derives the facts of every stored AI answer of a project again with
the current extractor (recommendation, sentiment, the mentions and the brand names no tracked brand
claims, from the answer text kept in the database; no provider is called). `--dry-run` writes
nothing and prints what a real run would change, with the brand names found most often. It
connects as `migrator`, and a second run finds nothing to do.

`backfill-ai-overview` writes an AI observation for each stored rank check that showed a Google AI
Overview and has none, from the stored payloads (no provider is called). It connects with the
worker's database and raw storage settings, and a second run writes nothing new.

`backfill-retrieval-results [--project UUID]` stores the pages that stored AI answers retrieved
(`ai.retrieval_results`), read again from their stored bodies (no provider is called). It
connects as `backfill-ai-overview` does, and a second run reads only what the first could not.
"""

from __future__ import annotations

import argparse
import asyncio
import getpass
import sys
import uuid
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta
from enum import StrEnum
from pathlib import Path

import asyncpg
from pydantic import TypeAdapter, ValidationError
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from idraft.ai.keyword_phrase import MeasuredKeyword, pick_keyword
from idraft.api.auth.passwords import (
    PASSWORD_MAX,
    PASSWORD_MIN,
    WeakPasswordError,
    WeakPasswordReason,
    check_policy,
    hash_password,
)
from idraft.api.schemas.common import Email, Name
from idraft.collectors.ai_overview_ingest import BackfillReport, backfill
from idraft.collectors.ai_rederive import ProjectNotFoundError, RederiveReport, rederive_project
from idraft.collectors.retrieval_backfill import RetrievalBackfillReport, backfill_retrieved
from idraft.config.settings import Settings, load_migrator_settings, load_settings
from idraft.db.engine import create_engine, create_session_factory
from idraft.devseed.guard import NotDevelopmentError, check_development
from idraft.storage.raw import open_raw_store

CONNECT_TIMEOUT_SECONDS = 5.0
OWNER_ROLE = "migrator"
_WEAK: dict[WeakPasswordReason, str] = {
    "too_short": f"The password must be at least {PASSWORD_MIN} characters.",
    "too_long": f"The password must be at most {PASSWORD_MAX} characters.",
    "contains_email": "The password must not contain the email name.",
    "breached": "The password appears in a known breach.",
    "unchanged": "The password is unchanged.",
}
_INSERT_USER = """
    INSERT INTO auth.users (email, name, password_hash, is_platform_operator, email_verified_at)
    VALUES ($1, $2, $3, true, now())
    ON CONFLICT (email) DO NOTHING
    RETURNING id
"""
_IS_OPERATOR = "SELECT is_platform_operator FROM auth.users WHERE email = $1"
_INSERT_AUDIT = """
    INSERT INTO ops.audit_logs (actor_type, actor_id, action, target_type, target_id)
    VALUES ('system', 'cli', 'auth.operator_created', 'user', $1)
"""


class Outcome(StrEnum):
    CREATED = "created"
    EXISTS_AS_OPERATOR = "exists_as_operator"
    EXISTS_AS_MEMBER = "exists_as_member"
    NOT_OWNER = "not_owner"


class _InputError(Exception):
    """The password could not be read. The message is for the person at the terminal."""


async def create_operator(database_url: str, *, email: str, name: str, password: str) -> Outcome:
    """Insert a verified platform operator. An existing account is never changed."""
    connection = await asyncpg.connect(database_url, timeout=CONNECT_TIMEOUT_SECONDS)
    try:
        if await connection.fetchval("SELECT current_user") != OWNER_ROLE:
            return Outcome.NOT_OWNER
        password_hash = hash_password(password)
        async with connection.transaction():
            user_id = await connection.fetchval(_INSERT_USER, email, name, password_hash)
            if user_id is None:
                is_operator = await connection.fetchval(_IS_OPERATOR, email)
                return Outcome.EXISTS_AS_OPERATOR if is_operator else Outcome.EXISTS_AS_MEMBER
            await connection.execute(_INSERT_AUDIT, str(user_id))
        return Outcome.CREATED
    finally:
        await connection.close()


def _read_password() -> str:
    """The password, from a prompt that does not echo, or from stdin when it is not a terminal.

    Read as bytes and decoded here, so input that is not UTF-8 is an answer, not a traceback.
    """
    if sys.stdin is None:
        raise _InputError("No password was given: standard input is closed.")
    if sys.stdin.isatty():  # pragma: no cover - needs a terminal
        first = getpass.getpass("Password: ")
        if first != getpass.getpass("Again: "):
            raise _InputError("The two passwords differ.")
        return first
    try:
        return sys.stdin.buffer.readline().decode("utf-8").rstrip("\r\n")
    except UnicodeDecodeError:
        raise _InputError("The password must be UTF-8 text.") from None


def _fail(message: str) -> int:
    sys.stderr.write(message + "\n")
    return 1


def _database_problem(error: Exception) -> str:
    """What went wrong, in words. Nothing from the exception is printed: it can quote the DSN."""
    if isinstance(error, asyncpg.InvalidAuthorizationSpecificationError):
        return "The database refused the credentials in DATABASE_URL."
    if isinstance(error, asyncpg.InvalidCatalogNameError):
        return "The database named in DATABASE_URL does not exist."
    if isinstance(error, asyncpg.UndefinedTableError | asyncpg.InvalidSchemaNameError):
        return "The schema is not migrated. Run python -m idraft.db.migrate first."
    if isinstance(error, asyncpg.PostgresError):
        return f"The database reported an error ({type(error).__name__})."
    return "Could not connect to the database."


def _create_operator(arguments: argparse.Namespace) -> int:
    settings = load_migrator_settings()
    try:
        email = TypeAdapter(Email).validate_python(arguments.email)
    except ValidationError:
        return _fail("The email must be one address, without spaces or hidden characters.")
    try:
        name = TypeAdapter(Name).validate_python(arguments.name)
    except ValidationError:
        return _fail("The name must be 1 to 120 characters, without hidden characters.")

    try:
        password = _read_password()
        check_policy(password, email=email)
    except _InputError as error:
        return _fail(str(error))
    except WeakPasswordError as error:
        return _fail(_WEAK[error.reason])

    try:
        outcome = asyncio.run(
            create_operator(settings.asyncpg_dsn, email=email, name=name, password=password)
        )
    except (OSError, TimeoutError, asyncpg.PostgresError) as error:
        return _fail(_database_problem(error))
    if outcome is Outcome.NOT_OWNER:
        return _fail(f"This command must connect as {OWNER_ROLE}. Check DATABASE_URL.")
    if outcome is Outcome.EXISTS_AS_OPERATOR:
        return _fail(
            f"An account with the email {email} already exists and is a platform operator. "
            "Nothing was changed."
        )
    if outcome is Outcome.EXISTS_AS_MEMBER:
        return _fail(
            f"An account with the email {email} already exists and is not a platform operator. "
            "This command does not promote accounts. Nothing was changed."
        )
    sys.stdout.write(f"Created platform operator {email}.\n")
    return 0


def _seed_eventus(arguments: argparse.Namespace) -> int:
    # Order matters: the guard runs before the fixture is read or any connection is opened.
    settings = load_settings()
    try:
        check_development(settings)
    except NotDevelopmentError as error:
        return _fail(f"Refused: {error} Nothing was written.")
    # Imported here: the seed pulls in the API's services, and the other commands stay light
    # (tests/test_cli.py keeps fastapi out of `import idraft.cli`).
    from idraft.devseed.context import SeedError
    from idraft.devseed.fixture import DEFAULT_FIXTURE, FixtureError, load_fixture
    from idraft.devseed.run import run_seed

    try:
        fixture = load_fixture(arguments.fixture or DEFAULT_FIXTURE)
    except FixtureError as error:
        return _fail(str(error))
    try:
        report = asyncio.run(run_seed(settings, fixture, arguments.workspace))
    except SeedError as error:
        return _fail(str(error))
    except (OSError, TimeoutError, SQLAlchemyError, asyncpg.PostgresError) as error:
        # The type only: a driver's message can quote the connection string.
        return _fail(
            f"The database could not be used ({type(error).__name__}). Earlier steps may already "
            "be written; run the seed again once the database is reachable."
        )
    sys.stdout.write("\n".join(report.lines()) + "\n")
    return 0


async def _quality_report(
    database_url: str, day: date, workspace_id: uuid.UUID | None, project_id: uuid.UUID | None
) -> str | None:
    """The table of AI quality checks for `day`, or None when the role is not the owner."""
    # Imported here with the other lazy imports: the checks stay out of `import idraft.cli`.
    from idraft.ai.quality import ai_quality_checks, render_table

    connection = await asyncpg.connect(database_url, timeout=CONNECT_TIMEOUT_SECONDS)
    try:
        if await connection.fetchval("SELECT current_user") != OWNER_ROLE:
            return None
        results = await ai_quality_checks(
            connection, day, workspace_id=workspace_id, project_id=project_id
        )
    finally:
        await connection.close()
    return render_table(results, day)


def _ai_quality(arguments: argparse.Namespace) -> int:
    settings = load_migrator_settings()
    day: date = arguments.day or datetime.now(UTC).date() - timedelta(days=1)
    try:
        report = asyncio.run(
            _quality_report(settings.asyncpg_dsn, day, arguments.workspace, arguments.project)
        )
    except (OSError, TimeoutError, asyncpg.PostgresError) as error:
        return _fail(_database_problem(error))
    if report is None:
        return _fail(f"This command must connect as {OWNER_ROLE}. Check DATABASE_URL.")
    sys.stdout.write(report + "\n")
    return 0


_UNKNOWN_PROMPTS = """
    SELECT p.id, v.text
    FROM ai.prompts p JOIN ai.prompt_versions v ON v.id = p.current_version_id
    WHERE p.intent = 'unknown' AND p.deleted_at IS NULL
"""
# `intent = 'unknown'` again: a person may have set it since the read. A funnel stage someone set
# is kept. `updated_at` moves with the row.
_SET_INTENT = """
    UPDATE ai.prompts
    SET intent = $2,
        funnel_stage = CASE WHEN funnel_stage = 'unknown' THEN $3 ELSE funnel_stage END,
        updated_at = now()
    WHERE id = ANY($1::uuid[]) AND intent = 'unknown'
"""


async def backfill_prompt_intent(database_url: str) -> dict[str, int] | None:
    """Prompts changed, by the intent they were given; None when the role is not the owner.

    Only `unknown` rows are touched: `ai.prompts` keeps no source for the intent, and an intent a
    person set is never `unknown`."""
    from idraft.ai.intent import classify_prompt_intent

    connection = await asyncpg.connect(database_url, timeout=CONNECT_TIMEOUT_SECONDS)
    try:
        if await connection.fetchval("SELECT current_user") != OWNER_ROLE:
            return None
        groups: dict[tuple[str, str], list[uuid.UUID]] = {}
        for row in await connection.fetch(_UNKNOWN_PROMPTS):
            groups.setdefault(classify_prompt_intent(row["text"]), []).append(row["id"])
        changed: dict[str, int] = {}
        async with connection.transaction():
            for (intent, stage), ids in groups.items():
                if intent == "unknown":
                    continue
                status = await connection.execute(_SET_INTENT, ids, intent, stage)
                changed[intent] = changed.get(intent, 0) + int(status.rsplit(" ", 1)[1])
        return changed
    finally:
        await connection.close()


def _backfill_prompt_intent(arguments: argparse.Namespace) -> int:
    settings = load_migrator_settings()
    try:
        changed = asyncio.run(backfill_prompt_intent(settings.asyncpg_dsn))
    except (OSError, TimeoutError, asyncpg.PostgresError) as error:
        return _fail(_database_problem(error))
    if changed is None:
        return _fail(f"This command must connect as {OWNER_ROLE}. Check DATABASE_URL.")
    lines = [f"{intent}: {count}" for intent, count in sorted(changed.items())]
    sys.stdout.write("\n".join([*lines, f"changed {sum(changed.values())} prompts"]) + "\n")
    return 0


async def rederive_facts(
    sqlalchemy_url: str, project_id: uuid.UUID, *, dry_run: bool
) -> RederiveReport | None:
    """The facts of a project's stored answers, derived again; None when the role is not the
    owner."""
    engine = create_async_engine(sqlalchemy_url, connect_args={"timeout": CONNECT_TIMEOUT_SECONDS})
    try:
        async with engine.connect() as connection:
            role: str = (await connection.execute(text("SELECT current_user"))).scalar_one()
        if role != OWNER_ROLE:
            return None
        return await rederive_project(
            async_sessionmaker(engine, expire_on_commit=False), project_id, dry_run=dry_run
        )
    finally:
        await engine.dispose()


def _rederive_facts(arguments: argparse.Namespace) -> int:
    settings = load_migrator_settings()
    try:
        report = asyncio.run(
            rederive_facts(settings.sqlalchemy_url, arguments.project, dry_run=arguments.dry_run)
        )
    except ProjectNotFoundError:
        return _fail("The project is not there.")
    except (OSError, TimeoutError, SQLAlchemyError) as error:
        return _fail(_database_problem(error))
    if report is None:
        return _fail(f"This command must connect as {OWNER_ROLE}. Check DATABASE_URL.")
    sentiment = ", ".join(f"{tone} {count}" for tone, count in sorted(report.sentiment.items()))
    top = ", ".join(f"{name} {count}" for name, count in report.top_brands.most_common(15))
    recommended = ", ".join(
        f"{name} {count}" for name, count in report.recommended_brands.most_common(15)
    )
    lines = [
        f"{'dry run: nothing written' if arguments.dry_run else 'derived again'}",
        f"answers to derive: {report.candidates}",
        f"answers derived: {report.rederived}",
        f"answers whose own brand mention changes: {report.mention_changes}",
        f"valid answers that recommend the own brand: {report.recommended}",
        f"valid answers by tone of the own brand: {sentiment or 'none'}",
        f"brand names no tracked brand claims: {report.brands}",
        f"most named: {top or 'none'}",
        f"most recommended: {recommended or 'none'}",
    ]
    sys.stdout.write("\n".join(lines) + "\n")
    return 0


async def backfill_ai_overview(settings: Settings) -> BackfillReport:
    """Observations for the stored rank checks that show an AI Overview and have none."""
    if (
        settings.r2_raw_endpoint is None
        or settings.r2_raw_access_key_id is None
        or settings.r2_raw_secret_access_key is None
    ):
        raise ValueError("raw storage is not configured")
    engine = create_engine(settings)
    try:
        async with open_raw_store(
            endpoint=settings.r2_raw_endpoint,
            bucket=settings.r2_raw_bucket,
            access_key_id=settings.r2_raw_access_key_id.get_secret_value(),
            secret_access_key=settings.r2_raw_secret_access_key.get_secret_value(),
        ) as store:
            return await backfill(create_session_factory(engine), store)
    finally:
        await engine.dispose()


def _backfill_ai_overview(arguments: argparse.Namespace) -> int:
    try:
        report = asyncio.run(backfill_ai_overview(load_settings()))
    except ValueError as error:
        return _fail(str(error))
    except (OSError, TimeoutError, SQLAlchemyError) as error:
        return _fail(_database_problem(error))
    sys.stdout.write(
        f"snapshots to read: {report.candidates}\nobservations written: {report.written}\n"
        f"left as they were: {report.skipped}\n"
    )
    return 0


async def backfill_retrieval_results(
    settings: Settings, project_id: uuid.UUID | None
) -> RetrievalBackfillReport:
    """The retrieved pages of stored answers that have none stored."""
    if (
        settings.r2_raw_endpoint is None
        or settings.r2_raw_access_key_id is None
        or settings.r2_raw_secret_access_key is None
    ):
        raise ValueError("raw storage is not configured")
    engine = create_engine(settings)
    try:
        async with open_raw_store(
            endpoint=settings.r2_raw_endpoint,
            bucket=settings.r2_raw_bucket,
            access_key_id=settings.r2_raw_access_key_id.get_secret_value(),
            secret_access_key=settings.r2_raw_secret_access_key.get_secret_value(),
        ) as store:
            return await backfill_retrieved(
                create_session_factory(engine), store, project_id=project_id
            )
    finally:
        await engine.dispose()


def _backfill_retrieval_results(arguments: argparse.Namespace) -> int:
    try:
        report = asyncio.run(backfill_retrieval_results(load_settings(), arguments.project))
    except ValueError as error:
        return _fail(str(error))
    except (OSError, TimeoutError, SQLAlchemyError) as error:
        return _fail(_database_problem(error))
    sys.stdout.write(
        f"answers to read: {report.candidates}\nanswers filled: {report.written}\n"
        f"left as they were: {report.skipped}\n"
    )
    return 0


# Prompt volumes are the Google (Labs) figure (Bing design, section 2), so the volume reads below
# name the source. _DELETE_ORPHANS does not: it only guards a delete.
# The place a prompt's keyword is measured at: its country, else the project's default location
# (the same rule as `idraft.keywords.prompt_links.prompt_location_id`).
_PROMPT_PLACE = """
    coalesce((SELECT min(loc.id) FROM core.locations loc
              WHERE loc.country_iso = p.country_iso AND loc.location_type = 'Country'),
             pr.default_location_id)
"""
_UNLINKED_PROMPTS = """
    SELECT p.id, p.workspace_id, p.project_id, p.language_code, v.text,
           __PLACE__ AS location_id
    FROM ai.prompts p
    JOIN ai.prompt_versions v ON v.id = p.current_version_id
    JOIN core.projects pr ON pr.id = p.project_id AND pr.workspace_id = p.workspace_id
    WHERE p.is_active AND p.deleted_at IS NULL
      AND ($1::uuid IS NULL OR p.project_id = $1)
      AND NOT EXISTS (SELECT 1 FROM core.keyword_prompt_links l WHERE l.prompt_id = p.id)
    ORDER BY p.created_at, p.id
""".replace("__PLACE__", _PROMPT_PLACE)
# Generated active links whose keyword has no volume at the prompt's place. A prompt that also has
# a link of another type (a person's choice) is left alone.
_RELINKABLE = """
    SELECT l.id AS link_id, l.keyword_id, l.is_primary, k.normalized_text, p.id, p.workspace_id,
           p.project_id, p.language_code, v.text, __PLACE__ AS location_id
    FROM core.keyword_prompt_links l
    JOIN seo.keywords k ON k.id = l.keyword_id AND k.workspace_id = l.workspace_id
    JOIN ai.prompts p ON p.id = l.prompt_id AND p.workspace_id = l.workspace_id
    JOIN ai.prompt_versions v ON v.id = p.current_version_id
    JOIN core.projects pr ON pr.id = p.project_id AND pr.workspace_id = p.workspace_id
    WHERE l.link_type = 'generated' AND l.status = 'active'
      AND p.is_active AND p.deleted_at IS NULL AND ($1::uuid IS NULL OR p.project_id = $1)
      AND NOT EXISTS (SELECT 1 FROM core.keyword_prompt_links o
                      WHERE o.prompt_id = p.id AND o.status = 'active'
                        AND o.link_type <> 'generated')
      AND NOT EXISTS (SELECT 1 FROM seo.keyword_metrics_current m
                      WHERE m.keyword_id = l.keyword_id AND m.workspace_id = l.workspace_id
                        AND m.language_code = k.language_code
                        AND m.location_id = __PLACE__
                        AND m.source = 'dataforseo_labs'
                        AND m.search_volume IS NOT NULL)
    ORDER BY p.created_at, p.id, l.is_primary DESC, l.id
""".replace("__PLACE__", _PROMPT_PLACE)
# The project's own keywords (tracked, or linked to one of its prompts) that have a volume.
_MEASURED_KEYWORDS = """
    SELECT k.text, k.language_code, m.location_id, max(m.search_volume) AS volume
    FROM seo.keywords k
    JOIN seo.keyword_metrics_current m ON m.keyword_id = k.id AND m.workspace_id = k.workspace_id
                                      AND m.language_code = k.language_code
                                      AND m.source = 'dataforseo_labs'
    WHERE k.workspace_id = $1 AND m.search_volume IS NOT NULL
      AND (EXISTS (SELECT 1 FROM seo.tracked_keywords t
                   WHERE t.keyword_id = k.id AND t.workspace_id = k.workspace_id
                     AND t.project_id = $2 AND t.deleted_at IS NULL)
           OR EXISTS (SELECT 1 FROM core.keyword_prompt_links l
                      WHERE l.keyword_id = k.id AND l.workspace_id = k.workspace_id
                        AND l.project_id = $2 AND l.status = 'active'))
    GROUP BY k.text, k.language_code, m.location_id
"""
_DELETE_LINK = "DELETE FROM core.keyword_prompt_links WHERE id = $1 AND link_type = 'generated'"
# A keyword nothing refers to any more and that holds no volume: made by an earlier run.
_DELETE_ORPHANS = """
    DELETE FROM seo.keywords k
    WHERE k.id = ANY($1::uuid[])
      AND NOT EXISTS (SELECT 1 FROM core.keyword_prompt_links l WHERE l.keyword_id = k.id)
      AND NOT EXISTS (SELECT 1 FROM seo.tracked_keywords t WHERE t.keyword_id = k.id)
      AND NOT EXISTS (SELECT 1 FROM seo.keyword_metrics_current m
                      WHERE m.keyword_id = k.id AND m.search_volume IS NOT NULL)
"""
# `xmax = 0` is true for a row this statement inserted and false for one it found.
_FIND_OR_MAKE_KEYWORD = """
    INSERT INTO seo.keywords (workspace_id, text, normalized_text, language_code)
    VALUES ($1, $2, $3, $4)
    ON CONFLICT (workspace_id, normalized_text, language_code)
    DO UPDATE SET text = seo.keywords.text
    RETURNING id, (xmax = 0) AS made
"""
_LINK = """
    INSERT INTO core.keyword_prompt_links
        (workspace_id, project_id, keyword_id, prompt_id, link_type, is_primary, status,
         method_version)
    VALUES ($1, $2, $3, $4, 'generated', $6, 'active', $5)
    ON CONFLICT (project_id, keyword_id, prompt_id) DO NOTHING
"""
# Linked keywords of a project with no metrics at any place, and no keyword metrics run waiting.
_WITHOUT_METRICS = """
    SELECT l.workspace_id, l.project_id, array_agg(DISTINCT l.keyword_id) AS keyword_ids
    FROM core.keyword_prompt_links l
    JOIN ai.prompts p ON p.id = l.prompt_id AND p.workspace_id = l.workspace_id
    JOIN core.projects pr ON pr.id = l.project_id AND pr.workspace_id = l.workspace_id
    WHERE l.status = 'active' AND p.is_active AND p.deleted_at IS NULL
      AND pr.deleted_at IS NULL AND ($1::uuid IS NULL OR l.project_id = $1)
      AND NOT EXISTS (SELECT 1 FROM seo.keyword_metrics_current m
                      WHERE m.keyword_id = l.keyword_id AND m.workspace_id = l.workspace_id
                        AND m.source = 'dataforseo_labs')
      AND NOT EXISTS (SELECT 1 FROM ops.collection_runs r
                      WHERE r.project_id = l.project_id AND r.workspace_id = l.workspace_id
                        AND r.workload = 'keyword_metrics' AND r.status = 'planned')
    GROUP BY l.workspace_id, l.project_id
"""
_QUEUE_RUN = """
    INSERT INTO ops.collection_runs
        (workspace_id, project_id, workload, window_start, window_end, trigger, status,
         created_by_type, config_snapshot)
    VALUES ($1, $2, 'keyword_metrics', now(), now() + interval '1 hour', 'manual', 'planned',
            'system', $3::jsonb)
"""
# 1: the head phrase of the prompt. 2: the best keyword of the project that has a volume, else a
# short core phrase (`idraft.ai.keyword_phrase.pick_keyword`).
KEYWORD_PICK_METHOD = 2
KEYWORD_METRICS_USD = 0.0004
_MeasuredByPlace = dict[tuple[int | None, str], list[MeasuredKeyword]]


async def _measured_keywords(
    connection: asyncpg.Connection, cache: dict[uuid.UUID, _MeasuredByPlace], row: asyncpg.Record
) -> list[MeasuredKeyword]:
    """The keywords of the prompt's project that have a volume at the prompt's place."""
    project = row["project_id"]
    if project not in cache:
        by_place: _MeasuredByPlace = {}
        for found in await connection.fetch(_MEASURED_KEYWORDS, row["workspace_id"], project):
            place = (found["location_id"], found["language_code"])
            by_place.setdefault(place, []).append(MeasuredKeyword(found["text"], found["volume"]))
        cache[project] = by_place
    return cache[project].get((row["location_id"], row["language_code"]), [])


async def _pick_keyword_row(
    connection: asyncpg.Connection, cache: dict[uuid.UUID, _MeasuredByPlace], row: asyncpg.Record
) -> asyncpg.Record | None:
    """Find or make the keyword for a prompt row; None when its text gives no usable phrase."""
    from idraft.keywords.text import KeywordRefusedError, check_keyword, normalize

    pick = pick_keyword(row["text"], await _measured_keywords(connection, cache, row))
    if pick is None:
        return None
    try:
        text = check_keyword(pick.text)
    except KeywordRefusedError:
        return None
    return await connection.fetchrow(
        _FIND_OR_MAKE_KEYWORD, row["workspace_id"], text, normalize(text), row["language_code"]
    )


async def link_prompt_keywords(
    database_url: str,
    *,
    queue_metrics: bool,
    project: uuid.UUID | None = None,
    relink: bool = False,
) -> dict[str, float] | None:
    """What was linked and queued, by name; None when the role is not the owner.

    Each live prompt without any link gets a keyword (the best keyword of its project that has a
    volume, else a short phrase made for it) and a primary `generated` link. A prompt whose text
    has no usable phrase is skipped and counted. Nothing is tracked, so no rank check is ever made
    for these keywords.

    With `relink`, a `generated` link whose keyword has no volume is first replaced by the same
    choice, and a keyword the replaced links leave unused (no link, not tracked, no volume) is
    deleted. A link a person made is never touched. A second run changes nothing."""
    import json

    connection = await asyncpg.connect(database_url, timeout=CONNECT_TIMEOUT_SECONDS)
    try:
        if await connection.fetchval("SELECT current_user") != OWNER_ROLE:
            return None
        counts: dict[str, float] = {}
        cache: dict[uuid.UUID, _MeasuredByPlace] = {}
        async with connection.transaction():
            if relink:
                counts.update(await _relink(connection, cache, project))
            counts.update(prompts=0, linked=0, keywords_made=0, keywords_reused=0, skipped=0)
            for row in await connection.fetch(_UNLINKED_PROMPTS, project):
                counts["prompts"] += 1
                keyword = await _pick_keyword_row(connection, cache, row)
                if keyword is None:
                    counts["skipped"] += 1
                    continue
                counts["keywords_made" if keyword["made"] else "keywords_reused"] += 1
                await connection.execute(
                    _LINK,
                    row["workspace_id"],
                    row["project_id"],
                    keyword["id"],
                    row["id"],
                    KEYWORD_PICK_METHOD,
                    True,
                )
                counts["linked"] += 1
            counts["runs_queued"] = counts["keywords_queued"] = 0
            if queue_metrics:
                for row in await connection.fetch(_WITHOUT_METRICS, project):
                    ids = [str(keyword_id) for keyword_id in row["keyword_ids"]]
                    await connection.execute(
                        _QUEUE_RUN,
                        row["workspace_id"],
                        row["project_id"],
                        json.dumps({"selector": {"keyword_ids": ids}}),
                    )
                    counts["runs_queued"] += 1
                    counts["keywords_queued"] += len(ids)
            counts["estimated_usd"] = round(counts["keywords_queued"] * KEYWORD_METRICS_USD, 4)
        return counts
    finally:
        await connection.close()


async def _relink(
    connection: asyncpg.Connection,
    cache: dict[uuid.UUID, _MeasuredByPlace],
    project: uuid.UUID | None,
) -> dict[str, float]:
    """Replace the generated links whose keyword has no volume; delete the keywords left unused."""
    rows = await connection.fetch(_RELINKABLE, project)
    counts: dict[str, float] = {
        "relink_candidates": len(rows),
        "relinked": 0,
        "relink_unchanged": 0,
        "relink_skipped": 0,
        "relink_keywords_made": 0,
    }
    released: set[uuid.UUID] = set()
    for row in rows:
        keyword = await _pick_keyword_row(connection, cache, row)
        if keyword is None:
            counts["relink_skipped"] += 1
        elif keyword["id"] == row["keyword_id"]:
            counts["relink_unchanged"] += 1
        else:
            await connection.execute(_DELETE_LINK, row["link_id"])
            await connection.execute(
                _LINK,
                row["workspace_id"],
                row["project_id"],
                keyword["id"],
                row["id"],
                KEYWORD_PICK_METHOD,
                row["is_primary"],
            )
            released.add(row["keyword_id"])
            counts["relinked"] += 1
            counts["relink_keywords_made"] += 1 if keyword["made"] else 0
    deleted = await connection.fetch(_DELETE_ORPHANS + " RETURNING k.id", list(released))
    counts["orphan_keywords_deleted"] = len(deleted)
    return counts


def _link_prompt_keywords(arguments: argparse.Namespace) -> int:
    settings = load_migrator_settings()
    try:
        counts = asyncio.run(
            link_prompt_keywords(
                settings.asyncpg_dsn,
                queue_metrics=arguments.queue_metrics,
                project=arguments.project,
                relink=arguments.relink,
            )
        )
    except (OSError, TimeoutError, asyncpg.PostgresError) as error:
        return _fail(_database_problem(error))
    if counts is None:
        return _fail(f"This command must connect as {OWNER_ROLE}. Check DATABASE_URL.")
    sys.stdout.write("\n".join(f"{name}: {value:g}" for name, value in counts.items()) + "\n")
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m idraft.cli", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    operator = commands.add_parser(
        "create-operator",
        help="create a verified platform operator; reads the password from a prompt or stdin",
    )
    operator.add_argument("--email", required=True)
    operator.add_argument("--name", required=True)
    operator.set_defaults(run=_create_operator)
    seed = commands.add_parser(
        "seed-eventus",
        help="development only: seed the Eventus Security AI prompt tracking project",
    )
    seed.add_argument("--workspace", default="digibranders", help="the workspace slug")
    seed.add_argument(
        "--fixture",
        type=Path,
        help="the fixture JSON to read (default: fixtures/ai-prompts/eventus-security.json)",
    )
    seed.set_defaults(run=_seed_eventus)
    quality = commands.add_parser(
        "ai-quality",
        help="print the AI quality checks (docs/25 section 9) for one UTC day; reads, never writes",
    )
    quality.add_argument(
        "--day", type=date.fromisoformat, help="the UTC day, YYYY-MM-DD (default: yesterday)"
    )
    quality.add_argument("--workspace", type=uuid.UUID, help="read one workspace only")
    quality.add_argument("--project", type=uuid.UUID, help="read one project only")
    quality.set_defaults(run=_ai_quality)
    backfill = commands.add_parser(
        "backfill-prompt-intent",
        help="set intent and funnel stage from the wording of every prompt whose intent is unknown",
    )
    backfill.set_defaults(run=_backfill_prompt_intent)
    rederive = commands.add_parser(
        "rederive-facts",
        help="derive the facts of a project's stored AI answers again with the current extractor",
    )
    rederive.add_argument("--project", type=uuid.UUID, required=True)
    rederive.add_argument(
        "--dry-run", action="store_true", help="write nothing, print what a run would change"
    )
    rederive.set_defaults(run=_rederive_facts)
    overview = commands.add_parser(
        "backfill-ai-overview",
        help="write AI observations for stored rank checks that showed an AI Overview",
    )
    overview.set_defaults(run=_backfill_ai_overview)
    retrieval = commands.add_parser(
        "backfill-retrieval-results",
        help="store the pages that stored AI answers retrieved, from their stored bodies",
    )
    retrieval.add_argument("--project", type=uuid.UUID, default=None)
    retrieval.set_defaults(run=_backfill_retrieval_results)
    link = commands.add_parser(
        "link-prompt-keywords",
        help="link every live prompt without a keyword to a keyword that has a search volume",
    )
    link.add_argument(
        "--queue-metrics",
        action="store_true",
        help="also queue a keyword metrics run for linked keywords that have no metrics yet",
    )
    link.add_argument(
        "--relink",
        action="store_true",
        help="first replace generated links whose keyword has no volume, and delete the unused "
        "keywords they leave",
    )
    link.add_argument("--project", type=uuid.UUID, help="one project only")
    link.set_defaults(run=_link_prompt_keywords)
    arguments = parser.parse_args(argv)
    code: int = arguments.run(arguments)
    return code


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
