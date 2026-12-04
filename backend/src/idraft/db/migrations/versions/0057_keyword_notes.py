"""Notes on a tracked keyword (Cannibalization drawer and Keyword detail).

A note belongs to one `seo.tracked_keywords` row: one keyword on one device in one location, which
is what both screens open. The row's id is stable: a settings change updates the row in place and
bumps `config_version` (`new_config_versions`), pausing sets `is_active` false and archiving sets
`deleted_at`, and none of them removes the row, so the notes stay and stay readable. A hard delete
of the tracked keyword removes its notes, because there is nothing left to attach them to. The
shape is the one of `core.page_notes` (migrations 0042 and 0043) without files: the API adds a
note, changes its body and mentions and marks it deleted; no role may delete a row, so Undo is one
update and the audit log can always name the note. The worker does not read it.

Revision ID: 0057
Revises: 0056
"""

from __future__ import annotations

from alembic import op

from idraft.db.ddl import column_grant, grants, statements, tenant_isolation

revision: str = "0057"
down_revision: str | None = "0056"
branch_labels: str | tuple[str, ...] | None = None
depends_on: str | tuple[str, ...] | None = None

_TABLE = """
CREATE TABLE core.keyword_notes (
    id                 uuid PRIMARY KEY DEFAULT uuidv7(),
    workspace_id       uuid NOT NULL,
    project_id         uuid NOT NULL,
    tracked_keyword_id uuid NOT NULL,
    author_id          uuid NOT NULL REFERENCES auth.users(id),
    body               text NOT NULL
        CHECK (char_length(body) BETWEEN 1 AND 2000 AND body = btrim(body)),
    mentions           jsonb NOT NULL DEFAULT '[]'
        CHECK (jsonb_typeof(mentions) = 'array' AND jsonb_array_length(mentions) <= 20),
    created_at         timestamptz NOT NULL DEFAULT now(),
    edited_at          timestamptz,
    deleted_at         timestamptz,
    deleted_by         uuid REFERENCES auth.users(id),
    CHECK ((deleted_at IS NULL) = (deleted_by IS NULL)),
    UNIQUE (id, workspace_id),
    FOREIGN KEY (project_id, workspace_id) REFERENCES core.projects(id, workspace_id)
        ON DELETE CASCADE,
    FOREIGN KEY (tracked_keyword_id, project_id, workspace_id)
        REFERENCES seo.tracked_keywords(id, project_id, workspace_id) ON DELETE CASCADE
);

CREATE INDEX keyword_notes_keyword
    ON core.keyword_notes (project_id, tracked_keyword_id, created_at DESC, id DESC)
    WHERE deleted_at IS NULL;
"""


def upgrade() -> None:
    for statement in statements(_TABLE):
        op.execute(statement)
    for statement in tenant_isolation("core.keyword_notes"):
        op.execute(statement)
    for statement in (
        *grants("core.keyword_notes", api="SELECT, INSERT"),
        column_grant(
            "core.keyword_notes",
            role="app_api",
            privilege="UPDATE",
            columns=("body", "mentions", "edited_at", "deleted_at", "deleted_by"),
        ),
    ):
        op.execute(statement)


def downgrade() -> None:
    # Local development only: the notes are lost.
    op.execute("DROP TABLE core.keyword_notes")
