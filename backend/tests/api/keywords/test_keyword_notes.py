"""Notes on a tracked keyword: reads, writes, who may do what, mentions and the audit entries."""

from __future__ import annotations

import json
import uuid
from dataclasses import dataclass

import httpx
import pytest

from idraft.api.resources import Resources
from tests.api.auth.support import Workspace, execute, fetch, fetchrow, make_workspace
from tests.api.entities.support import Caller, member, problem
from tests.api.internal_links.support import audit_rows, read_site
from tests.api.keywords.support import errors, keyword_project, project_url, tracked_id
from tests.conftest import PostgresServer

ACTIONS = (
    "keyword_note.created",
    "keyword_note.updated",
    "keyword_note.deleted",
    "keyword_note.restored",
)


@dataclass(frozen=True)
class Site:
    workspace: Workspace
    project: uuid.UUID
    keyword: str
    editor: Caller
    pages: dict[str, int]

    def notes(self, *parts: object, keyword: str | None = None) -> str:
        return "/".join(
            [
                project_url(
                    self.workspace, self.project, "tracked-keywords", keyword or self.keyword
                ),
                "notes",
                *map(str, parts),
            ]
        )


async def _site(api: httpx.AsyncClient, pg: PostgresServer, resources: Resources) -> Site:
    workspace = await make_workspace(pg)
    project = await keyword_project(pg, workspace)
    _, pages, _ = await read_site(pg, workspace, project)
    editor = await member(resources, pg, workspace, "editor")
    keyword = await tracked_id(api, workspace, project, editor, "blue shoes")
    return Site(workspace, project, keyword, editor, pages)


async def _add(api: httpx.AsyncClient, site: Site, caller: Caller, body: str = "A note") -> str:
    response = await api.post(site.notes(), json={"body": body}, headers=caller.headers)
    assert response.status_code == 201, response.text
    note_id: str = response.json()["data"]["id"]
    return note_id


async def _listed(api: httpx.AsyncClient, site: Site, caller: Caller) -> list[dict[str, object]]:
    response = await api.get(site.notes(), headers=caller.headers)
    assert response.status_code == 200, response.text
    notes: list[dict[str, object]] = response.json()["data"]
    return notes


async def test_an_editor_adds_a_note_and_it_is_listed(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    site = await _site(api, migrated, resources)

    created = await api.post(
        site.notes(), json={"body": " Check again\r\nlater "}, headers=site.editor.headers
    )

    assert created.status_code == 201, created.text
    note = created.json()["data"]
    assert set(note) == {
        "id",
        "author",
        "body",
        "mentions",
        "attachments",
        "created_at",
        "edited_at",
        "can_edit",
        "can_delete",
    }
    assert note["author"] == {"id": str(site.editor.user_id), "name": "Jane Doe"}
    assert note["body"] == "Check again\nlater"
    assert note["mentions"] == []
    assert note["edited_at"] is None
    assert (note["can_edit"], note["can_delete"]) == (True, True)
    assert await _listed(api, site, site.editor) == [note]


async def test_notes_are_listed_newest_first_in_pages(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    site = await _site(api, migrated, resources)
    first = await _add(api, site, site.editor, "one")
    second = await _add(api, site, site.editor, "two")
    third = await _add(api, site, site.editor, "three")
    # Two notes of the same instant: the id breaks the tie.
    await execute(
        migrated,
        "UPDATE core.keyword_notes SET created_at = (SELECT created_at FROM core.keyword_notes "
        "WHERE id = $1) WHERE id = $2",
        uuid.UUID(first),
        uuid.UUID(second),
    )

    every = await api.get(site.notes(), headers=site.editor.headers)
    page_one = await api.get(site.notes(), params={"limit": 2}, headers=site.editor.headers)
    cursor = page_one.json()["meta"]["next_cursor"]
    page_two = await api.get(
        site.notes(), params={"limit": 2, "cursor": cursor}, headers=site.editor.headers
    )

    assert [note["id"] for note in every.json()["data"]] == [third, second, first]
    assert every.json()["meta"] == {"limit": 50, "next_cursor": None, "has_more": False, "total": 3}
    assert [note["id"] for note in page_one.json()["data"]] == [third, second]
    assert page_one.json()["meta"]["has_more"] is True
    assert page_one.json()["meta"]["total"] == 3
    assert [note["id"] for note in page_two.json()["data"]] == [first]
    assert page_two.json()["meta"]["next_cursor"] is None
    for limit in (0, 101):
        refused = await api.get(site.notes(), params={"limit": limit}, headers=site.editor.headers)
        assert refused.status_code == 422, limit


@pytest.mark.parametrize(
    "body",
    ["", "   ", "\n\n", "a\x00b", "x" * 2001],
    ids=["empty", "spaces", "newlines", "null character", "2,001 characters"],
)
async def test_a_body_that_is_empty_too_long_or_holds_a_null_character_is_refused(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, body: str
) -> None:
    site = await _site(api, migrated, resources)
    note_id = await _add(api, site, site.editor, "kept")

    created = await api.post(site.notes(), json={"body": body}, headers=site.editor.headers)
    changed = await api.patch(site.notes(note_id), json={"body": body}, headers=site.editor.headers)

    assert problem(created) == (422, "validation_failed")
    assert problem(changed) == (422, "validation_failed")
    assert [note["body"] for note in await _listed(api, site, site.editor)] == ["kept"]
    assert len(await audit_rows(migrated, site.workspace, "keyword_note.created")) == 1


async def test_only_the_author_changes_a_note(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    site = await _site(api, migrated, resources)
    note_id = await _add(api, site, site.editor, "first")

    changed = await api.patch(
        site.notes(note_id), json={"body": " second "}, headers=site.editor.headers
    )
    again = await api.patch(
        site.notes(note_id), json={"body": "second"}, headers=site.editor.headers
    )

    assert changed.status_code == 200, changed.text
    note = changed.json()["data"]
    assert note["body"] == "second"
    assert note["edited_at"] is not None
    assert again.json()["data"] == note
    for role in ("editor", "admin", "owner", "viewer"):
        other = await member(resources, migrated, site.workspace, role)
        refused = await api.patch(site.notes(note_id), json={"body": "x"}, headers=other.headers)
        assert problem(refused) == (403, "forbidden"), role
    assert await _listed(api, site, site.editor) == [note]
    assert len(await audit_rows(migrated, site.workspace, "keyword_note.updated")) == 1


async def test_the_author_an_owner_and_an_admin_delete_a_note_and_nobody_else(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    site = await _site(api, migrated, resources)
    own = await _add(api, site, site.editor, "own")
    for_admin = await _add(api, site, site.editor, "for the admin")
    for_owner = await _add(api, site, site.editor, "for the owner")

    for role in ("editor", "viewer"):
        other = await member(resources, migrated, site.workspace, role)
        refused = await api.delete(site.notes(own), headers=other.headers)
        assert problem(refused) == (403, "forbidden"), role

    deleted = await api.delete(site.notes(own), headers=site.editor.headers)
    second = await api.delete(site.notes(own), headers=site.editor.headers)
    changed = await api.patch(site.notes(own), json={"body": "x"}, headers=site.editor.headers)
    for role, note_id in (("admin", for_admin), ("owner", for_owner)):
        manager = await member(resources, migrated, site.workspace, role)
        by_manager = await api.delete(site.notes(note_id), headers=manager.headers)
        assert by_manager.status_code == 204, role

    assert deleted.status_code == 204, deleted.text
    assert deleted.content == b""
    assert problem(second) == (404, "not_found")
    assert problem(changed) == (404, "not_found")
    assert await _listed(api, site, site.editor) == []
    # A delete is soft: every row is still there.
    rows = await fetch(
        migrated,
        "SELECT deleted_at, deleted_by FROM core.keyword_notes WHERE project_id = $1",
        site.project,
    )
    assert len(rows) == 3
    assert all(row["deleted_at"] is not None for row in rows)


async def test_the_one_who_deleted_a_note_brings_it_back(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    site = await _site(api, migrated, resources)
    other = await member(resources, migrated, site.workspace, "editor")
    admin = await member(resources, migrated, site.workspace, "admin")
    own = await _add(api, site, site.editor, "own")
    by_admin = await _add(api, site, site.editor, "deleted by the admin")
    written = {note["id"]: note for note in await _listed(api, site, site.editor)}

    not_deleted = await api.post(site.notes(own, "restore"), headers=site.editor.headers)
    await api.delete(site.notes(own), headers=site.editor.headers)
    await api.delete(site.notes(by_admin), headers=admin.headers)
    by_other = await api.post(site.notes(own, "restore"), headers=other.headers)
    by_author = await api.post(site.notes(by_admin, "restore"), headers=site.editor.headers)
    restored = await api.post(site.notes(own, "restore"), headers=site.editor.headers)
    admin_restored = await api.post(site.notes(by_admin, "restore"), headers=admin.headers)

    assert problem(not_deleted) == (404, "not_found")
    assert problem(by_other) == (403, "forbidden")
    assert problem(by_author) == (403, "forbidden")
    assert restored.status_code == 200, restored.text
    assert restored.json()["data"] == written[own]
    assert admin_restored.status_code == 200, admin_restored.text
    assert admin_restored.json()["data"]["author"]["id"] == str(site.editor.user_id)
    assert {note["id"]: note for note in await _listed(api, site, site.editor)} == written


async def test_a_reader_is_told_what_they_may_do_with_each_note(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    site = await _site(api, migrated, resources)
    await _add(api, site, site.editor)

    async def may(role: str) -> tuple[object, object]:
        reader = await member(resources, migrated, site.workspace, role)
        (note,) = await _listed(api, site, reader)
        return note["can_edit"], note["can_delete"]

    assert await may("viewer") == (False, False)
    assert await may("editor") == (False, False)
    assert await may("admin") == (False, True)
    assert await may("owner") == (False, True)
    viewer = await member(resources, migrated, site.workspace, "viewer")
    refused = await api.post(site.notes(), json={"body": "x"}, headers=viewer.headers)
    assert problem(refused) == (403, "forbidden")
    assert len(await audit_rows(migrated, site.workspace, "keyword_note.created")) == 1


async def test_a_note_belongs_to_one_keyword_of_one_project_of_one_workspace(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    site = await _site(api, migrated, resources)
    sibling = await keyword_project(migrated, site.workspace)
    elsewhere = await tracked_id(api, site.workspace, sibling, site.editor, "red shoes")
    same_project = await tracked_id(api, site.workspace, site.project, site.editor, "green shoes")
    other = await make_workspace(migrated, name="Other")
    outsider = await member(resources, migrated, other, "owner")
    note_id = await _add(api, site, site.editor)
    body = {"body": "x"}
    headers = site.editor.headers

    # The keyword is tracked in the sibling project, so it is not found under this one.
    foreign = project_url(site.workspace, site.project, "tracked-keywords", elsewhere, "notes")
    assert problem(await api.get(foreign, headers=headers)) == (404, "not_found")
    assert problem(await api.post(foreign, json=body, headers=headers)) == (404, "not_found")
    # The note is on one keyword: under another it does not exist.
    under_other = site.notes(note_id, keyword=same_project)
    assert problem(await api.patch(under_other, json=body, headers=headers)) == (404, "not_found")
    assert problem(await api.delete(under_other, headers=headers)) == (404, "not_found")
    assert (await api.get(site.notes(keyword=same_project), headers=headers)).json()["data"] == []
    missing = site.notes(keyword=str(uuid.uuid4()))
    assert problem(await api.get(missing, headers=headers)) == (404, "not_found")
    assert (await api.get(site.notes(keyword="not-a-uuid"), headers=headers)).status_code == 422
    for response in (
        await api.get(site.notes(), headers=outsider.headers),
        await api.post(site.notes(), json=body, headers=outsider.headers),
        await api.patch(site.notes(note_id), json=body, headers=outsider.headers),
        await api.delete(site.notes(note_id), headers=outsider.headers),
        await api.post(site.notes(note_id, "restore"), headers=outsider.headers),
    ):
        assert response.status_code == 404, response.request.method
    assert [note["body"] for note in await _listed(api, site, site.editor)] == ["A note"]


async def test_a_paused_keyword_keeps_its_notes_readable(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    site = await _site(api, migrated, resources)
    await _add(api, site, site.editor)

    await execute(
        migrated,
        "UPDATE seo.tracked_keywords SET is_active = false, deleted_at = now() WHERE id = $1",
        uuid.UUID(site.keyword),
    )

    assert [note["body"] for note in await _listed(api, site, site.editor)] == ["A note"]


async def test_user_and_page_mentions_are_kept_and_the_page_shows_its_path(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    site = await _site(api, migrated, resources)
    teammate = await member(resources, migrated, site.workspace, "viewer")
    page = {"type": "page", "label": "@/blog/a", "target": str(site.pages["/blog/a"])}
    user = {"type": "user", "label": "@Jane Doe", "target": str(teammate.user_id)}

    created = await api.post(
        site.notes(),
        json={"body": "Ask @Jane Doe to fold in @/blog/a", "mentions": [page, user]},
        headers=site.editor.headers,
    )

    assert created.status_code == 201, created.text
    assert created.json()["data"]["mentions"] == [
        {**page, "path": "/blog/a"},
        {**user, "path": None},
    ]
    row = await fetchrow(
        migrated,
        "SELECT mentions FROM core.keyword_notes WHERE id = $1",
        uuid.UUID(created.json()["data"]["id"]),
    )
    assert json.loads(row["mentions"]) == [page, user]
    # A change that sends no mentions keeps the ones still in the text.
    kept = await api.patch(
        site.notes(created.json()["data"]["id"]),
        json={"body": "Ask @Jane Doe again"},
        headers=site.editor.headers,
    )
    assert [mention["type"] for mention in kept.json()["data"]["mentions"]] == ["user"]


@pytest.mark.parametrize(
    "mention",
    [
        {"type": "issue", "label": "@missing_title", "target": "missing_title"},
        {"type": "keyword", "label": '@"blue shoes"', "target": "blue shoes"},
    ],
    ids=["issue", "keyword"],
)
async def test_an_issue_or_a_keyword_mention_is_refused(
    api: httpx.AsyncClient,
    resources: Resources,
    migrated: PostgresServer,
    mention: dict[str, str],
) -> None:
    site = await _site(api, migrated, resources)
    note_id = await _add(api, site, site.editor, "kept")
    body = f"See {mention['label']}"

    created = await api.post(
        site.notes(), json={"body": body, "mentions": [mention]}, headers=site.editor.headers
    )
    changed = await api.patch(
        site.notes(note_id), json={"body": body, "mentions": [mention]}, headers=site.editor.headers
    )

    for response in (created, changed):
        assert problem(response) == (422, "validation_failed")
        assert errors(response) == [("mentions[0].type", "mention_not_allowed")]
    assert [note["body"] for note in await _listed(api, site, site.editor)] == ["kept"]


async def test_a_mention_of_an_unknown_page_or_teammate_is_refused(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    site = await _site(api, migrated, resources)
    outsider = await member(resources, migrated, await make_workspace(migrated), "viewer")
    page = {"type": "page", "label": "@/nowhere", "target": "999999999"}
    user = {"type": "user", "label": "@Jane Doe", "target": str(outsider.user_id)}

    response = await api.post(
        site.notes(),
        json={"body": "@/nowhere and @Jane Doe", "mentions": [page, user]},
        headers=site.editor.headers,
    )

    assert errors(response) == [
        ("mentions[0].target", "mention_target_unknown"),
        ("mentions[1].target", "mention_target_unknown"),
    ]
    assert await _listed(api, site, site.editor) == []


async def test_every_write_is_audited_with_ids_and_never_the_body(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    site = await _site(api, migrated, resources)

    note_id = await _add(api, site, site.editor, "secret first")
    await api.patch(
        site.notes(note_id), json={"body": "secret second"}, headers=site.editor.headers
    )
    await api.delete(site.notes(note_id), headers=site.editor.headers)
    await api.post(site.notes(note_id, "restore"), headers=site.editor.headers)

    rows = await fetch(
        migrated,
        "SELECT action, target_type, target_id, actor_id, before, after FROM ops.audit_logs "
        "WHERE workspace_id = $1 AND action LIKE 'keyword_note.%' ORDER BY id",
        site.workspace.id,
    )
    assert [row["action"] for row in rows] == list(ACTIONS)
    assert {(row["target_type"], row["target_id"], row["actor_id"]) for row in rows} == {
        ("keyword_note", note_id, str(site.editor.user_id))
    }
    assert not any("secret" in f"{row['before']}{row['after']}" for row in rows)
    created = (await audit_rows(migrated, site.workspace, "keyword_note.created"))[0]
    assert created["after"] == {"tracked_keyword_id": site.keyword, "mentions": []}
