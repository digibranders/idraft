"""Notes and note files on a tracked keyword and on a prompt: the rules of the page notes
(`tests/api/internal_links/test_page_notes.py`, `test_page_note_files.py`) hold for both."""

from __future__ import annotations

import uuid
from dataclasses import dataclass, replace
from typing import Any

import httpx
import pytest
from fastapi import FastAPI

from idraft.api.keywords.keyword_note_files import KeywordNoteFileService
from idraft.api.resources import Resources
from tests.api.ai.support import added
from tests.api.auth.support import Workspace, execute, fetch, make_workspace
from tests.api.entities.support import Caller, member, problem
from tests.api.internal_links.support import audit_rows, read_site
from tests.api.keywords.support import errors, keyword_project, project_url, tracked_id
from tests.collectors.test_fetching import MemoryStore
from tests.conftest import PostgresServer

PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" + b"\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00"
)
PDF = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n"
TEXT = b"A plain note.\n"
HTML = b"<!DOCTYPE html><html><body>hi</body></html>"
KINDS = ["keyword", "prompt"]


@dataclass(frozen=True)
class Subject:
    """A tracked keyword or a prompt of a project, with an editor of its workspace."""

    kind: str
    workspace: Workspace
    project: uuid.UUID
    owner: str
    editor: Caller
    pages: dict[str, int]

    @property
    def base(self) -> str:
        segment = "tracked-keywords" if self.kind == "keyword" else "prompts"
        return project_url(self.workspace, self.project, segment, self.owner)

    def notes(self, *parts: object) -> str:
        return "/".join([self.base, "notes", *map(str, parts)])

    @property
    def uploads(self) -> str:
        return f"{self.base}/note-attachments"

    def file(self, attachment_id: object) -> str:
        return f"{self.uploads}/{attachment_id}"

    def table(self, suffix: str = "notes") -> str:
        return f"core.{self.kind}_{suffix}"

    @property
    def column(self) -> str:
        return "tracked_keyword_id" if self.kind == "keyword" else "prompt_id"


async def _owner(
    api: httpx.AsyncClient,
    pg: PostgresServer,
    workspace: Workspace,
    project: uuid.UUID,
    editor: Caller,
    kind: str,
    text: str,
) -> str:
    if kind == "keyword":
        return await tracked_id(api, workspace, project, editor, text)
    return await added(api, workspace, project, editor, f"{text} for a startup")


async def _subject(
    api: httpx.AsyncClient, pg: PostgresServer, resources: Resources, kind: str
) -> Subject:
    workspace = await make_workspace(pg)
    project = await keyword_project(pg, workspace)
    _, pages, _ = await read_site(pg, workspace, project)
    editor = await member(resources, pg, workspace, "editor")
    owner = await _owner(api, pg, workspace, project, editor, kind, "blue shoes")
    return Subject(kind, workspace, project, owner, editor, pages)


async def _send(
    api: httpx.AsyncClient,
    subject: Subject,
    caller: Caller,
    data: bytes = TEXT,
    name: str = "a.txt",
) -> httpx.Response:
    return await api.post(
        subject.uploads,
        files={"file": (name, data, "application/octet-stream")},
        headers=caller.headers,
    )


async def _upload(
    api: httpx.AsyncClient,
    subject: Subject,
    caller: Caller,
    data: bytes = TEXT,
    name: str = "a.txt",
) -> dict[str, Any]:
    response = await _send(api, subject, caller, data, name)
    assert response.status_code == 201, response.text
    file: dict[str, Any] = response.json()["data"]
    return file


async def _write(
    api: httpx.AsyncClient,
    subject: Subject,
    caller: Caller,
    body: str,
    ids: list[str] | None,
    note_id: str | None = None,
) -> httpx.Response:
    payload: dict[str, Any] = {"body": body}
    if ids is not None:
        payload["attachment_ids"] = ids
    if note_id is None:
        return await api.post(subject.notes(), json=payload, headers=caller.headers)
    return await api.patch(subject.notes(note_id), json=payload, headers=caller.headers)


async def _note(
    api: httpx.AsyncClient,
    subject: Subject,
    caller: Caller,
    body: str = "A note",
    *files: dict[str, Any],
) -> str:
    response = await _write(api, subject, caller, body, [file["id"] for file in files])
    assert response.status_code == 201, response.text
    note_id: str = response.json()["data"]["id"]
    return note_id


async def _rows(pg: PostgresServer, subject: Subject) -> list[dict[str, Any]]:
    rows = await fetch(
        pg,
        f"SELECT id, note_id, uploaded_by, storage_key, removed_at FROM "
        f"{subject.table('note_attachments')} WHERE workspace_id = $1 ORDER BY created_at",
        subject.workspace.id,
    )
    return [dict(row) for row in rows]


@pytest.mark.parametrize("kind", KINDS)
async def test_a_note_with_files_and_no_text_is_listed_with_its_files_and_they_download(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, kind: str
) -> None:
    subject = await _subject(api, migrated, resources, kind)
    viewer = await member(resources, migrated, subject.workspace, "viewer")
    png = await _upload(api, subject, subject.editor, PNG, "shot.png")
    pdf = await _upload(api, subject, subject.editor, PDF, "brief.pdf")

    note_id = await _note(api, subject, subject.editor, "", png, pdf)

    listed = await api.get(subject.notes(), headers=viewer.headers)
    [note] = listed.json()["data"]
    assert note["id"] == note_id
    assert note["body"] == ""
    assert [(f["name"], f["content_type"], f["is_image"]) for f in note["attachments"]] == [
        ("shot.png", "image/png", True),
        ("brief.pdf", "application/pdf", False),
    ]
    assert note["attachments"][0]["url"] == subject.file(png["id"]).removeprefix("http://test")
    shown = await api.get(subject.file(png["id"]), headers=viewer.headers)
    assert (shown.status_code, shown.content) == (200, PNG)
    assert shown.headers["content-disposition"] == "inline"
    assert shown.headers["x-content-type-options"] == "nosniff"
    assert shown.headers["content-security-policy"] == "default-src 'none'; sandbox"
    saved = await api.get(subject.file(pdf["id"]), headers=viewer.headers)
    assert saved.headers["content-disposition"].startswith('attachment; filename="brief.pdf"')
    assert [row["note_id"] for row in await _rows(migrated, subject)] == [uuid.UUID(note_id)] * 2


@pytest.mark.parametrize("kind", KINDS)
async def test_a_note_needs_text_or_a_file(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, kind: str
) -> None:
    subject = await _subject(api, migrated, resources, kind)
    note_id = await _note(api, subject, subject.editor, "kept")

    created = await _write(api, subject, subject.editor, "  ", [])
    changed = await _write(api, subject, subject.editor, "", None, note_id)

    assert errors(created) == [("body", "body_required")]
    assert errors(changed) == [("body", "body_required")]
    assert len(await audit_rows(migrated, subject.workspace, f"{kind}_note.created")) == 1


@pytest.mark.parametrize("kind", KINDS)
async def test_the_type_is_decided_by_the_content_and_a_hostile_file_is_refused(
    api: httpx.AsyncClient,
    resources: Resources,
    migrated: PostgresServer,
    import_store: MemoryStore,
    kind: str,
) -> None:
    subject = await _subject(api, migrated, resources, kind)

    named_text = await _upload(api, subject, subject.editor, PNG, "photo.txt")
    page = await _send(api, subject, subject.editor, HTML, "a.png")
    empty = await _send(api, subject, subject.editor, b"", "a.txt")

    assert named_text["content_type"] == "image/png"
    assert problem(page) == (415, "unsupported_media_type")
    assert errors(empty) == [("file", "file_empty")]
    assert len(import_store.objects) == 1
    assert len(await _rows(migrated, subject)) == 1
    assert len(await audit_rows(migrated, subject.workspace, f"{kind}_note.file_uploaded")) == 1


@pytest.mark.parametrize("kind", KINDS)
async def test_a_viewer_reads_but_cannot_write_or_upload(
    api: httpx.AsyncClient,
    resources: Resources,
    migrated: PostgresServer,
    import_store: MemoryStore,
    kind: str,
) -> None:
    subject = await _subject(api, migrated, resources, kind)
    viewer = await member(resources, migrated, subject.workspace, "viewer")
    note_id = await _note(api, subject, subject.editor)

    read = await api.get(subject.notes(), headers=viewer.headers)
    write = await _write(api, subject, viewer, "x", [])
    edit = await _write(api, subject, viewer, "x", None, note_id)
    delete = await api.delete(subject.notes(note_id), headers=viewer.headers)
    upload = await _send(api, subject, viewer)

    assert read.status_code == 200
    assert [problem(r) for r in (write, edit, delete, upload)] == [(403, "forbidden")] * 4
    assert len(import_store.objects) == 0
    assert (await api.get(subject.notes(), headers=viewer.headers)).json()["data"][0]["body"] == (
        "A note"
    )


@pytest.mark.parametrize("kind", KINDS)
async def test_another_workspace_finds_no_note_and_no_file(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, kind: str
) -> None:
    subject = await _subject(api, migrated, resources, kind)
    stranger_site = await _subject(api, migrated, resources, kind)
    stranger = stranger_site.editor
    file = await _upload(api, subject, subject.editor)
    note_id = await _note(api, subject, subject.editor, "A note", file)
    body = {"body": "x"}

    responses = [
        await api.get(subject.notes(), headers=stranger.headers),
        await api.post(subject.notes(), json=body, headers=stranger.headers),
        await api.patch(subject.notes(note_id), json=body, headers=stranger.headers),
        await api.delete(subject.notes(note_id), headers=stranger.headers),
        await api.post(subject.notes(note_id, "restore"), headers=stranger.headers),
        await _send(api, subject, stranger),
        await api.get(subject.file(file["id"]), headers=stranger.headers),
    ]

    assert [r.status_code for r in responses] == [404] * 7
    # Inside their own workspace the same file is not found under another owner either.
    assert (
        await api.get(stranger_site.file(file["id"]), headers=stranger.headers)
    ).status_code == 404


@pytest.mark.parametrize("kind", KINDS)
async def test_a_file_is_attached_only_by_its_uploader_once_and_to_its_own_owner(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, kind: str
) -> None:
    subject = await _subject(api, migrated, resources, kind)
    teammate = await member(resources, migrated, subject.workspace, "editor")
    elsewhere = replace(
        subject,
        owner=await _owner(
            api, migrated, subject.workspace, subject.project, subject.editor, kind, "red shoes"
        ),
    )
    theirs = await _upload(api, subject, teammate)
    other_owner = await _upload(api, elsewhere, subject.editor)
    mine = await _upload(api, subject, subject.editor)
    await _note(api, subject, subject.editor, "first", mine)

    for file_id in (theirs["id"], other_owner["id"], mine["id"], str(uuid.uuid4())):
        response = await _write(api, subject, subject.editor, "again", [file_id])
        assert errors(response) == [("attachment_ids[0]", "attachment_unavailable")], file_id
    too_many = [(await _upload(api, subject, subject.editor))["id"] for _ in range(6)]
    assert errors(await _write(api, subject, subject.editor, "six", too_many)) == [
        ("attachment_ids", "too_many_attachments")
    ]
    assert len(await audit_rows(migrated, subject.workspace, f"{kind}_note.created")) == 1


@pytest.mark.parametrize("kind", KINDS)
async def test_a_file_follows_its_note_through_a_removal_a_delete_and_an_undo(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, kind: str
) -> None:
    subject = await _subject(api, migrated, resources, kind)
    admin = await member(resources, migrated, subject.workspace, "admin")
    kept = await _upload(api, subject, subject.editor, PNG, "k.png")
    dropped = await _upload(api, subject, subject.editor)
    note_id = await _note(api, subject, subject.editor, "n", kept, dropped)

    async def status(file: dict[str, Any]) -> int:
        return (await api.get(subject.file(file["id"]), headers=subject.editor.headers)).status_code

    await _write(api, subject, subject.editor, "n", [kept["id"]], note_id)
    assert (await status(kept), await status(dropped)) == (200, 404)
    await api.delete(subject.notes(note_id), headers=subject.editor.headers)
    assert await status(kept) == 404
    # Only the one who deleted brings it back, and the file comes back with it.
    refused = await api.post(subject.notes(note_id, "restore"), headers=admin.headers)
    assert problem(refused) == (403, "forbidden")
    restored = await api.post(subject.notes(note_id, "restore"), headers=subject.editor.headers)
    assert restored.status_code == 200
    assert [f["id"] for f in restored.json()["data"]["attachments"]] == [kept["id"]]
    assert await status(kept) == 200
    # No stored file is removed: the rows stay, the dropped one marked removed.
    rows = {str(row["id"]): row["removed_at"] is not None for row in await _rows(migrated, subject)}
    assert rows == {kept["id"]: False, dropped["id"]: True}


@pytest.mark.parametrize("kind", KINDS)
async def test_the_audit_entries_hold_ids_and_file_names_and_never_the_text(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, kind: str
) -> None:
    subject = await _subject(api, migrated, resources, kind)
    png = await _upload(api, subject, subject.editor, PNG, "shot.png")
    note_id = await _note(api, subject, subject.editor, "secret first", png)
    await _write(api, subject, subject.editor, "secret second", [], note_id)
    await api.delete(subject.notes(note_id), headers=subject.editor.headers)
    await api.post(subject.notes(note_id, "restore"), headers=subject.editor.headers)

    rows = await fetch(
        migrated,
        "SELECT action, target_type, target_id, before, after FROM ops.audit_logs "
        "WHERE workspace_id = $1 AND action LIKE $2 ORDER BY id",
        subject.workspace.id,
        f"{kind}_note.%",
    )

    assert [row["action"].removeprefix(f"{kind}_note.") for row in rows] == [
        "file_uploaded",
        "created",
        "updated",
        "deleted",
        "restored",
    ]
    assert not any("secret" in f"{row['before']}{row['after']}" for row in rows)
    held = [{"id": png["id"], "name": "shot.png", "size": len(PNG)}]
    created = (await audit_rows(migrated, subject.workspace, f"{kind}_note.created"))[0]
    updated = (await audit_rows(migrated, subject.workspace, f"{kind}_note.updated"))[0]
    assert created["after"] == {
        subject.column: subject.owner,
        "mentions": [],
        "attachment_ids": held,
    }
    assert updated["before"] == {"mentions": [], "attachment_ids": held}
    assert updated["after"] == {"mentions": []}
    uploaded = (await audit_rows(migrated, subject.workspace, f"{kind}_note.file_uploaded"))[0]
    assert uploaded["after"] == {
        subject.column: subject.owner,
        "name": "shot.png",
        "size": len(PNG),
        "content_type": "image/png",
    }
    targets = {row["target_type"] for row in rows}
    assert targets == {f"{kind}_note", f"{kind}_note_attachment"}


async def test_the_quota_counts_the_files_of_every_kind_of_note_together(
    api: httpx.AsyncClient,
    resources: Resources,
    migrated: PostgresServer,
    import_store: MemoryStore,
) -> None:
    keyword = await _subject(api, migrated, resources, "keyword")
    prompt_owner = await _owner(
        api, migrated, keyword.workspace, keyword.project, keyword.editor, "prompt", "red shoes"
    )
    prompt = replace(keyword, kind="prompt", owner=prompt_owner)
    await execute(
        migrated,
        "INSERT INTO core.workspace_quotas (workspace_id, max_note_file_bytes) VALUES ($1, 1000) "
        "ON CONFLICT (workspace_id) DO UPDATE SET max_note_file_bytes = 1000",
        keyword.workspace.id,
    )

    first = await _send(api, keyword, keyword.editor, b"x" * 600, "one.txt")
    second = await _send(api, prompt, prompt.editor, b"x" * 600, "two.txt")
    third = await _send(api, prompt, prompt.editor, b"x" * 400, "three.txt")

    assert first.status_code == 201, first.text
    assert problem(second) == (422, "quota_exceeded")
    assert (second.json()["limit"], second.json()["used"], second.json()["requested"]) == (
        1000,
        600,
        600,
    )
    assert third.status_code == 201, third.text
    assert len(import_store.objects) == 2


async def test_without_storage_a_keyword_file_is_503_and_nothing_is_recorded(
    api: httpx.AsyncClient,
    auth_app: FastAPI,
    resources: Resources,
    migrated: PostgresServer,
) -> None:
    subject = await _subject(api, migrated, resources, "keyword")
    auth_app.state.resources = replace(
        resources,
        keyword_note_files=KeywordNoteFileService(sessions=resources.sessions, store=None),
    )

    response = await _send(api, subject, subject.editor)

    assert problem(response) == (503, "storage_unavailable")
    assert await _rows(migrated, subject) == []


# ---- notes of a prompt, which has no test of its own elsewhere ----


async def test_prompt_notes_are_added_listed_newest_first_in_pages_and_changed_by_their_author(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    subject = await _subject(api, migrated, resources, "prompt")
    teammate = await member(resources, migrated, subject.workspace, "editor")
    ids = [await _note(api, subject, subject.editor, text) for text in ("one", "two", "three")]

    page_one = await api.get(subject.notes(), params={"limit": 2}, headers=subject.editor.headers)
    cursor = page_one.json()["meta"]["next_cursor"]
    page_two = await api.get(
        subject.notes(), params={"limit": 2, "cursor": cursor}, headers=subject.editor.headers
    )
    taken = await _write(api, subject, teammate, "mine now", None, ids[0])
    changed = await _write(api, subject, subject.editor, " edited ", None, ids[0])

    assert [n["id"] for n in page_one.json()["data"]] == [ids[2], ids[1]]
    assert page_one.json()["meta"]["total"] == 3
    assert [n["id"] for n in page_two.json()["data"]] == [ids[0]]
    assert problem(taken) == (403, "forbidden")
    assert changed.json()["data"]["body"] == "edited"
    assert changed.json()["data"]["edited_at"] is not None


async def test_a_prompt_note_is_deleted_by_its_author_or_an_admin_and_only_the_deleter_restores(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    subject = await _subject(api, migrated, resources, "prompt")
    admin = await member(resources, migrated, subject.workspace, "admin")
    teammate = await member(resources, migrated, subject.workspace, "editor")
    mine = await _note(api, subject, subject.editor, "mine")
    theirs = await _note(api, subject, subject.editor, "theirs")

    assert (await api.delete(subject.notes(mine), headers=teammate.headers)).status_code == 403
    assert (
        await api.delete(subject.notes(mine), headers=subject.editor.headers)
    ).status_code == 204
    assert (await api.delete(subject.notes(theirs), headers=admin.headers)).status_code == 204
    assert problem(await api.delete(subject.notes(mine), headers=admin.headers)) == (
        404,
        "not_found",
    )
    assert (
        await api.post(subject.notes(mine, "restore"), headers=admin.headers)
    ).status_code == 403
    restored = await api.post(subject.notes(mine, "restore"), headers=subject.editor.headers)
    assert restored.status_code == 200
    listed = await api.get(subject.notes(), headers=subject.editor.headers)
    assert [n["body"] for n in listed.json()["data"]] == ["mine"]
    assert listed.json()["meta"]["total"] == 1


async def test_prompt_notes_of_an_archived_prompt_stay_readable_and_a_missing_prompt_is_404(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    subject = await _subject(api, migrated, resources, "prompt")
    file = await _upload(api, subject, subject.editor, PNG, "shot.png")
    await _note(api, subject, subject.editor, "before", file)
    await execute(
        migrated,
        "UPDATE ai.prompts SET is_active = false, deleted_at = now() WHERE id = $1",
        uuid.UUID(subject.owner),
    )

    listed = await api.get(subject.notes(), headers=subject.editor.headers)
    shown = await api.get(subject.file(file["id"]), headers=subject.editor.headers)
    missing = replace(subject, owner=str(uuid.uuid4()))

    assert [n["body"] for n in listed.json()["data"]] == ["before"]
    assert (shown.status_code, shown.content) == (200, PNG)
    assert problem(await api.get(missing.notes(), headers=subject.editor.headers)) == (
        404,
        "not_found",
    )
    assert problem(await _send(api, missing, subject.editor)) == (404, "not_found")


async def test_a_deleted_prompt_takes_no_write_but_an_archived_one_does(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    subject = await _subject(api, migrated, resources, "prompt")
    file = await _upload(api, subject, subject.editor, PNG, "shot.png")
    note_id = await _note(api, subject, subject.editor, "before", file)
    spare = await _upload(api, subject, subject.editor)
    gone = await _note(api, subject, subject.editor, "gone")
    await api.delete(subject.notes(gone), headers=subject.editor.headers)
    prompt = uuid.UUID(subject.owner)
    # Archived (`is_active` false): the notes still take writes.
    await execute(migrated, "UPDATE ai.prompts SET is_active = false WHERE id = $1", prompt)
    assert (await _write(api, subject, subject.editor, "archived", [])).status_code == 201
    await execute(migrated, "UPDATE ai.prompts SET deleted_at = now() WHERE id = $1", prompt)

    writes = [
        await _write(api, subject, subject.editor, "x", []),
        await _write(api, subject, subject.editor, "y", None, note_id),
        await api.delete(subject.notes(note_id), headers=subject.editor.headers),
        await api.post(subject.notes(gone, "restore"), headers=subject.editor.headers),
        await _send(api, subject, subject.editor),
    ]
    listed = await api.get(subject.notes(), headers=subject.editor.headers)
    shown = await api.get(subject.file(file["id"]), headers=subject.editor.headers)

    assert [problem(r) for r in writes] == [(404, "not_found")] * 5
    assert [n["body"] for n in listed.json()["data"]] == ["archived", "before"]
    assert (shown.status_code, shown.content) == (200, PNG)
    assert [str(row["id"]) for row in await _rows(migrated, subject)] == [file["id"], spare["id"]]


async def test_an_archived_keyword_keeps_taking_notes_and_files(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    subject = await _subject(api, migrated, resources, "keyword")
    await execute(
        migrated,
        "UPDATE seo.tracked_keywords SET is_active = false, deleted_at = now() WHERE id = $1",
        uuid.UUID(subject.owner),
    )

    file = await _send(api, subject, subject.editor)
    written = await _write(api, subject, subject.editor, "after the archive", [])

    assert file.status_code == 201, file.text
    assert written.status_code == 201, written.text


async def test_a_prompt_of_another_project_is_not_found_under_this_one(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    subject = await _subject(api, migrated, resources, "prompt")
    sibling = await keyword_project(migrated, subject.workspace)
    elsewhere = replace(subject, project=sibling)

    assert problem(await api.get(elsewhere.notes(), headers=subject.editor.headers)) == (
        404,
        "not_found",
    )
    assert problem(await _write(api, elsewhere, subject.editor, "x", [])) == (404, "not_found")


@pytest.mark.parametrize("kind", KINDS)
async def test_mentions_are_checked_by_type_for_each_kind(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, kind: str
) -> None:
    subject = await _subject(api, migrated, resources, kind)
    page = str(subject.pages["/pricing"])
    teammate = await member(resources, migrated, subject.workspace, "viewer")

    def mention(type_: str, label: str, target: str) -> dict[str, str]:
        return {"type": type_, "label": label, "target": target}

    allowed = [
        mention("user", "@Jane", str(teammate.user_id)),
        mention("page", "@pricing", page),
    ]
    text = "ask @Jane about @pricing"
    created = await api.post(
        subject.notes(), json={"body": text, "mentions": allowed}, headers=subject.editor.headers
    )
    issue = await api.post(
        subject.notes(),
        json={"body": "see @i", "mentions": [mention("issue", "@i", "x")]},
        headers=subject.editor.headers,
    )
    unknown = await api.post(
        subject.notes(),
        json={"body": "see @p", "mentions": [mention("page", "@p", "999999999")]},
        headers=subject.editor.headers,
    )
    keyword = await api.post(
        subject.notes(),
        json={"body": "see @kw", "mentions": [mention("keyword", "@kw", "blue shoes")]},
        headers=subject.editor.headers,
    )

    assert created.status_code == 201, created.text
    assert [m["type"] for m in created.json()["data"]["mentions"]] == ["user", "page"]
    assert created.json()["data"]["mentions"][1]["path"] == "/pricing"
    assert errors(issue) == [("mentions[0].type", "mention_not_allowed")]
    assert errors(unknown) == [("mentions[0].target", "mention_target_unknown")]
    # A keyword is not mentioned in a keyword note, and is in a prompt note (when tracked).
    if kind == "keyword":
        assert errors(keyword) == [("mentions[0].type", "mention_not_allowed")]
        return
    assert errors(keyword) == [("mentions[0].target", "mention_target_unknown")]
    await tracked_id(api, subject.workspace, subject.project, subject.editor, "blue shoes")
    tracked = await api.post(
        subject.notes(),
        json={"body": "see @kw", "mentions": [mention("keyword", "@kw", "blue shoes")]},
        headers=subject.editor.headers,
    )
    assert tracked.status_code == 201, tracked.text
