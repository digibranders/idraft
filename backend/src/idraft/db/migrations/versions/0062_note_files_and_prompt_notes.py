"""Files on keyword notes, and notes on a prompt with their files (Keywords and Prompts drawers).

A keyword note may now hold files as a page note does, so `core.keyword_note_attachments` has the
shape of `core.page_note_attachments` (migration 0044) and the body check of `core.keyword_notes`
allows an empty body; the service refuses an empty body with no live file. A prompt note is a
keyword note on `ai.prompts` (migration 0057 with its mentions column), with the same files table.
Notes of an archived prompt (`deleted_at`) are kept and readable; a hard delete of the prompt
removes its notes, because there is nothing left to attach them to. As before, the API adds
rows, attaches files and marks files and notes removed; no role may delete a row, and the worker
reads none of these tables. The workspace's cap on note files (`max_note_file_bytes`) counts the
files of all three kinds of note.

Revision ID: 0062
Revises: 0061
"""

from __future__ import annotations

from alembic import op

from idraft.db.ddl import column_grant, grants, statements, tenant_isolation

revision: str = "0062"
down_revision: str | None = "0061"
branch_labels: str | tuple[str, ...] | None = None
depends_on: str | tuple[str, ...] | None = None

_CONTENT_TYPES = (
    "('image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain', "
    "'text/csv')"
)

_TABLES = f"""
CREATE TABLE core.keyword_note_attachments (
    id                 uuid PRIMARY KEY DEFAULT uuidv7(),
    workspace_id       uuid NOT NULL,
    project_id         uuid NOT NULL,
    tracked_keyword_id uuid NOT NULL,
    note_id            uuid,
    uploaded_by        uuid NOT NULL REFERENCES auth.users(id),
    storage_key        text NOT NULL UNIQUE,
    original_name      text NOT NULL CHECK (char_length(original_name) BETWEEN 1 AND 255),
    size_bytes         bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
    content_type       text NOT NULL CHECK (content_type IN {_CONTENT_TYPES}),
    created_at         timestamptz NOT NULL DEFAULT now(),
    removed_at         timestamptz,
    CHECK (removed_at IS NULL OR note_id IS NOT NULL),
    FOREIGN KEY (note_id, workspace_id) REFERENCES core.keyword_notes(id, workspace_id),
    FOREIGN KEY (project_id, workspace_id) REFERENCES core.projects(id, workspace_id)
        ON DELETE CASCADE,
    FOREIGN KEY (tracked_keyword_id, project_id, workspace_id)
        REFERENCES seo.tracked_keywords(id, project_id, workspace_id) ON DELETE CASCADE
);

CREATE INDEX keyword_note_attachments_note ON core.keyword_note_attachments (note_id)
    WHERE note_id IS NOT NULL AND removed_at IS NULL;

CREATE INDEX keyword_note_attachments_workspace ON core.keyword_note_attachments (workspace_id)
    INCLUDE (size_bytes);

CREATE TABLE core.prompt_notes (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    workspace_id uuid NOT NULL,
    project_id   uuid NOT NULL,
    prompt_id    uuid NOT NULL,
    author_id    uuid NOT NULL REFERENCES auth.users(id),
    body         text NOT NULL CHECK (char_length(body) <= 2000 AND body = btrim(body)),
    mentions     jsonb NOT NULL DEFAULT '[]'
        CHECK (jsonb_typeof(mentions) = 'array' AND jsonb_array_length(mentions) <= 20),
    created_at   timestamptz NOT NULL DEFAULT now(),
    edited_at    timestamptz,
    deleted_at   timestamptz,
    deleted_by   uuid REFERENCES auth.users(id),
    CHECK ((deleted_at IS NULL) = (deleted_by IS NULL)),
    UNIQUE (id, workspace_id),
    FOREIGN KEY (project_id, workspace_id) REFERENCES core.projects(id, workspace_id)
        ON DELETE CASCADE,
    FOREIGN KEY (prompt_id, workspace_id) REFERENCES ai.prompts(id, workspace_id)
        ON DELETE CASCADE
);

CREATE INDEX prompt_notes_prompt
    ON core.prompt_notes (project_id, prompt_id, created_at DESC, id DESC)
    WHERE deleted_at IS NULL;

CREATE TABLE core.prompt_note_attachments (
    id            uuid PRIMARY KEY DEFAULT uuidv7(),
    workspace_id  uuid NOT NULL,
    project_id    uuid NOT NULL,
    prompt_id     uuid NOT NULL,
    note_id       uuid,
    uploaded_by   uuid NOT NULL REFERENCES auth.users(id),
    storage_key   text NOT NULL UNIQUE,
    original_name text NOT NULL CHECK (char_length(original_name) BETWEEN 1 AND 255),
    size_bytes    bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
    content_type  text NOT NULL CHECK (content_type IN {_CONTENT_TYPES}),
    created_at    timestamptz NOT NULL DEFAULT now(),
    removed_at    timestamptz,
    CHECK (removed_at IS NULL OR note_id IS NOT NULL),
    FOREIGN KEY (note_id, workspace_id) REFERENCES core.prompt_notes(id, workspace_id),
    FOREIGN KEY (project_id, workspace_id) REFERENCES core.projects(id, workspace_id)
        ON DELETE CASCADE,
    FOREIGN KEY (prompt_id, workspace_id) REFERENCES ai.prompts(id, workspace_id)
        ON DELETE CASCADE
);

CREATE INDEX prompt_note_attachments_note ON core.prompt_note_attachments (note_id)
    WHERE note_id IS NOT NULL AND removed_at IS NULL;

CREATE INDEX prompt_note_attachments_workspace ON core.prompt_note_attachments (workspace_id)
    INCLUDE (size_bytes);
"""


def upgrade() -> None:
    op.execute("ALTER TABLE core.keyword_notes DROP CONSTRAINT keyword_notes_body_check")
    op.execute(
        "ALTER TABLE core.keyword_notes ADD CONSTRAINT keyword_notes_body_check "
        "CHECK (char_length(body) <= 2000 AND body = btrim(body))"
    )
    for statement in statements(_TABLES):
        op.execute(statement)
    for table in (
        "core.keyword_note_attachments",
        "core.prompt_notes",
        "core.prompt_note_attachments",
    ):
        for statement in tenant_isolation(table):
            op.execute(statement)
    for statement in (
        *grants("core.keyword_note_attachments", api="SELECT, INSERT"),
        column_grant(
            "core.keyword_note_attachments",
            role="app_api",
            privilege="UPDATE",
            columns=("note_id", "removed_at"),
        ),
        *grants("core.prompt_notes", api="SELECT, INSERT"),
        column_grant(
            "core.prompt_notes",
            role="app_api",
            privilege="UPDATE",
            columns=("body", "mentions", "edited_at", "deleted_at", "deleted_by"),
        ),
        *grants("core.prompt_note_attachments", api="SELECT, INSERT"),
        column_grant(
            "core.prompt_note_attachments",
            role="app_api",
            privilege="UPDATE",
            columns=("note_id", "removed_at"),
        ),
    ):
        op.execute(statement)


def downgrade() -> None:
    # Local development only: the file rows and the prompt notes are lost, and the old body check
    # needs no empty note.
    op.execute("DROP TABLE core.prompt_note_attachments")
    op.execute("DROP TABLE core.prompt_notes")
    op.execute("DROP TABLE core.keyword_note_attachments")
    op.execute("ALTER TABLE core.keyword_notes DROP CONSTRAINT keyword_notes_body_check")
    op.execute(
        "ALTER TABLE core.keyword_notes ADD CONSTRAINT keyword_notes_body_check "
        "CHECK (char_length(body) BETWEEN 1 AND 2000 AND body = btrim(body))"
    )
