import type { HttpHandler } from 'msw';

import { noteHandlers } from './note-handlers';
import { problem } from '../respond';

const PROJECT = '/api/v1/workspaces/{workspace_id}/projects/{project_id}';

/**
 * The notes and note files of a tracked keyword and of a prompt in the mocked app: the answers of the page notes, kept
 * per owner in the same store, so each owner has its own notes, and a keyword's notes are the same wherever it opens.
 * Any id is an owner here: the keyword and the prompt tables of the mocks are not asked.
 */
export const keywordAndPromptNoteHandlers: HttpHandler[] = [
  ...noteHandlers({
    notes: `${PROJECT}/tracked-keywords/{tracked_keyword_id}/notes`,
    files: `${PROJECT}/tracked-keywords/{tracked_keyword_id}/note-attachments`,
    file: `${PROJECT}/tracked-keywords/{tracked_keyword_id}/note-attachments/{attachment_id}`,
    ownerParam: 'tracked_keyword_id',
    prefix: 'keyword:',
    ownerOf: (request, params) => {
      const id = String(params.tracked_keyword_id);
      return id === '' ? problem(request, 'not_found') : id;
    },
    fileUrl: (workspaceId, projectId, id, fileId) =>
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/tracked-keywords/${id}/note-attachments/${fileId}`,
  }),
  ...noteHandlers({
    notes: `${PROJECT}/prompts/{prompt_id}/notes`,
    files: `${PROJECT}/prompts/{prompt_id}/note-attachments`,
    file: `${PROJECT}/prompts/{prompt_id}/note-attachments/{attachment_id}`,
    ownerParam: 'prompt_id',
    prefix: 'prompt:',
    ownerOf: (request, params) => {
      const id = String(params.prompt_id);
      return id === '' ? problem(request, 'not_found') : id;
    },
    fileUrl: (workspaceId, projectId, id, fileId) =>
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/prompts/${id}/note-attachments/${fileId}`,
  }),
];
