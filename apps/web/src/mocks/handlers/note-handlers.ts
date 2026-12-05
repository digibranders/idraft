import { HttpResponse, type HttpHandler } from 'msw';

import { can, projectCaller, type ProjectCaller } from './access';
import { queryError } from './rules';
import {
  add as addNote,
  change as changeNote,
  fileOf as noteFile,
  notesAfter,
  remove as removeNote,
  restore as restoreNote,
  uploadFile,
  type NoteActor,
  type NoteFailure,
  type NoteField,
} from '../internal-links-notes';
import { checkBody, invalid, invalidField, mock, noContent, problem } from '../respond';
import type { Problem } from '@/lib/api/types';
import { PAGE_NOTE, PAGE_NOTES, PAGE_NOTE_FILE, PAGE_NOTE_FILES } from '@/lib/internal-links/queries';
import { NOTE_FILE_MAX_BYTES } from '@/lib/pages/note-files';

/** The routes of the notes of one kind of owner (a page, a tracked keyword, a prompt): the same answers for each. */
export interface NoteRoutes {
  /** The notes route, `{note_id}` and `/restore` follow it. */
  notes: string;
  /** The upload route, and the route of one file. */
  files: string;
  file: string;
  /** The path parameter that names the owner. */
  ownerParam: string;
  /** Held in front of the owner's id in the store, so a page `12` and a keyword `12` are two owners. */
  prefix: string;
  /** The owner's id, or the answer for one that is not found or malformed. */
  ownerOf: (request: Request, params: Params) => string | HttpResponse<Problem>;
  /** The API path of a file of the owner. */
  fileUrl: (workspaceId: string, projectId: string, ownerId: string, fileId: string) => string;
}

type Params = Readonly<Record<string, string | readonly string[] | undefined>>;

/** The caller of a notes route, with what the notes are about: the answers of the notes routes before a note is looked at. */
function noteCaller(
  config: NoteRoutes,
  request: Request,
  cookies: Readonly<Record<string, string>>,
  params: Params,
  gate: { permission: 'data:read' | 'notes:write'; query?: readonly string[] },
): { caller: ProjectCaller; urlId: string; actor: NoteActor } | HttpResponse<Problem> {
  const caller = projectCaller(request, cookies, params.workspace_id, params.project_id, gate);
  if (caller instanceof Response) return caller;
  const owner = config.ownerOf(request, params);
  if (typeof owner !== 'string') return owner;
  const { user } = caller.session;
  return {
    caller,
    urlId: `${config.prefix}${owner}`,
    actor: {
      id: user.user_id,
      name: user.name,
      role: caller.access.membership.role,
      writes: can(caller.access, 'notes:write'),
    },
  };
}

const NOTE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The `422` for a note id that is no UUID (the path parameter is typed in the API). */
const noteIdError = (request: Request, id: string): HttpResponse<Problem> | null =>
  NOTE_ID.test(id)
    ? null
    : invalid(request, [
        { location: 'path', path: 'note_id', code: 'uuid_parsing', message: 'Input should be a valid UUID.' },
      ]);

/** The answer for a refused note write, with the API's wording. */
function noteFailure(
  request: Request,
  error: NoteFailure,
  forbidden: string,
  detail?: string,
  field?: NoteField,
): HttpResponse<Problem> {
  if (error === 'invalid') {
    return invalidField(request, field?.path ?? 'body', field?.code ?? 'value_error', detail ?? 'Not a note.');
  }
  return error === 'not_found' ? problem(request, 'not_found') : problem(request, 'forbidden', { detail: forbidden });
}

/** The members of a note write besides `body`. */
const NOTE_STRUCTURED = ['mentions', 'attachment_ids'] as const;

/** `limit` of the notes list: 1 to 100, 50 when left out. `null` when it is not a whole number in range. */
function noteLimit(url: URL): number | null {
  const given = url.searchParams.get('limit');
  if (given === null) return 50;
  const limit = Number(given);
  return Number.isInteger(limit) && limit >= 1 && limit <= 100 ? limit : null;
}

/** The seven routes of the notes of one kind of owner, answered from `internal-links-notes.ts`. */
export function noteHandlers(config: NoteRoutes): HttpHandler[] {
  // The routes of the three kinds have one shape (the schemas are the same), so the page's typed paths stand for all
  const notes = config.notes as typeof PAGE_NOTES;
  const note = `${config.notes}/{note_id}` as typeof PAGE_NOTE;
  const restore = `${config.notes}/{note_id}/restore` as `${typeof PAGE_NOTE}/restore`;
  const files = config.files as typeof PAGE_NOTE_FILES;
  const file = config.file as typeof PAGE_NOTE_FILE;
  return [
    mock('get', notes, ({ request, cookies, params }) => {
      const found = noteCaller(config, request, cookies, params, {
        permission: 'data:read',
        query: ['cursor', 'limit'],
      });
      if (found instanceof Response) return found;
      const limit = noteLimit(found.caller.url);
      if (limit === null) {
        return invalid(request, [queryError('limit', 'range', 'Input should be between 1 and 100.')]);
      }
      const cursor = found.caller.url.searchParams.get('cursor');
      const window = notesAfter(found.caller.project.project_id, found.urlId, found.actor, cursor, limit);
      if (window === null)
        return invalid(request, [queryError('cursor', 'invalid_cursor', 'Not a cursor of this list.')]);
      return HttpResponse.json({
        data: window.notes,
        meta: { limit, next_cursor: window.next, has_more: window.next !== null, total: window.total },
      });
    }),

    mock('post', notes, async ({ request, cookies, params }) => {
      const found = noteCaller(config, request, cookies, params, { permission: 'notes:write' });
      if (found instanceof Response) return found;
      const body = await request.json();
      const refused = checkBody(request, body, { required: ['body'], structured: NOTE_STRUCTURED });
      if (refused !== null) return refused;
      const made = addNote(
        found.caller.project.project_id,
        found.urlId,
        found.actor,
        body.body,
        body.mentions,
        body.attachment_ids,
      );
      return made.ok
        ? HttpResponse.json({ data: made.note }, { status: 201 })
        : noteFailure(request, made.error, '', made.detail, made.field);
    }),

    mock('patch', note, async ({ request, cookies, params }) => {
      const found = noteCaller(config, request, cookies, params, { permission: 'notes:write' });
      if (found instanceof Response) return found;
      const badId = noteIdError(request, String(params.note_id));
      if (badId !== null) return badId;
      const body = await request.json();
      const refused = checkBody(request, body, { required: ['body'], structured: NOTE_STRUCTURED });
      if (refused !== null) return refused;
      const changed = changeNote(
        found.caller.project.project_id,
        found.urlId,
        String(params.note_id),
        found.actor,
        body.body,
        body.mentions,
        body.attachment_ids,
      );
      return changed.ok
        ? HttpResponse.json({ data: changed.note })
        : noteFailure(
            request,
            changed.error,
            'Only the one who wrote a note can change it.',
            changed.detail,
            changed.field,
          );
    }),

    mock('delete', note, ({ request, cookies, params }) => {
      const found = noteCaller(config, request, cookies, params, { permission: 'notes:write' });
      if (found instanceof Response) return found;
      const badId = noteIdError(request, String(params.note_id));
      if (badId !== null) return badId;
      const removed = removeNote(found.caller.project.project_id, found.urlId, String(params.note_id), found.actor);
      return removed.ok
        ? noContent()
        : noteFailure(request, removed.error, 'Only the one who wrote a note, an owner or an admin can delete it.');
    }),

    mock('post', restore, ({ request, cookies, params }) => {
      const found = noteCaller(config, request, cookies, params, { permission: 'notes:write' });
      if (found instanceof Response) return found;
      const badId = noteIdError(request, String(params.note_id));
      if (badId !== null) return badId;
      const back = restoreNote(found.caller.project.project_id, found.urlId, String(params.note_id), found.actor);
      return back.ok
        ? HttpResponse.json({ data: back.note })
        : noteFailure(request, back.error, 'Only the one who deleted a note can bring it back.');
    }),

    mock(
      'post',
      files,
      async ({ request, cookies, params }) => {
        const found = noteCaller(config, request, cookies, params, { permission: 'notes:write' });
        if (found instanceof Response) return found;
        if (!(request.headers.get('content-type') ?? '').includes('multipart/form-data')) {
          return problem(request, 'unsupported_media_type', { detail: 'Upload the file as multipart/form-data.' });
        }
        const file = (await request.formData()).get('file');
        if (!(file instanceof File)) return invalidField(request, 'file', 'missing', 'Field required');
        const stored = uploadFile(
          found.caller.access.workspace.workspace_id,
          found.caller.project.project_id,
          found.urlId,
          found.actor,
          {
            name: file.name,
            type: file.type,
            bytes: new Uint8Array(await file.arrayBuffer()),
          },
          (id) =>
            config.fileUrl(
              found.caller.access.workspace.workspace_id,
              found.caller.project.project_id,
              String((params as Params)[config.ownerParam]),
              id,
            ),
        );
        if (stored.ok) return HttpResponse.json({ data: stored.file }, { status: 201 });
        switch (stored.error) {
          case 'too_large':
            return problem(request, 'payload_too_large', { detail: stored.detail, limit_bytes: NOTE_FILE_MAX_BYTES });
          case 'type':
            return problem(request, 'unsupported_media_type', { detail: stored.detail });
          case 'empty':
            return invalidField(request, 'file', 'file_empty', stored.detail);
          case 'quota':
            return problem(request, 'quota_exceeded', { detail: stored.detail, ...stored.quota });
        }
      },
      // Above the 1 MB of every other route: the file is checked against its own 10 MB above, the form may carry its parts
      { maxBodyBytes: NOTE_FILE_MAX_BYTES + 1024 * 1024 },
    ),

    mock('get', file, ({ request, cookies, params }) => {
      const found = noteCaller(config, request, cookies, params, { permission: 'data:read' });
      if (found instanceof Response) return found;
      const stored = noteFile(found.caller.project.project_id, found.urlId, String(params.attachment_id));
      if (stored === undefined) return problem(request, 'not_found');
      // As the API serves it: the stored type, never sniffed, a sandbox, and images shown in place
      return new HttpResponse(stored.bytes, {
        headers: {
          'content-type': stored.type,
          'content-disposition': stored.type.startsWith('image/') ? 'inline' : `attachment; filename="${stored.name}"`,
          'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'; sandbox",
        },
      });
    }),
  ];
}
