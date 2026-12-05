import { describe, expect, it } from 'vitest';

import { MOCK_PROJECTS, MOCK_WORKSPACE } from '../fixtures';
import { mockBrowser } from '@/test/mock-api';

const [fynix] = MOCK_PROJECTS;
if (!fynix) throw new Error('The fixture projects are missing');
const P = `/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${fynix.project_id}`;
const KEYWORD = '0192f000-0000-7000-8000-0000000000aa';
const PROMPT = '0192f000-0000-7000-8000-0000000000bb';

describe.each([
  ['a tracked keyword', `${P}/tracked-keywords/${KEYWORD}`, `${P}/tracked-keywords/${PROMPT}`],
  ['a prompt', `${P}/prompts/${PROMPT}`, `${P}/prompts/${KEYWORD}`],
])('the mocked notes of %s', (_name, owner, other) => {
  it('keeps notes per owner, hides a deleted one, and brings it back for the one who deleted it', async () => {
    const editor = mockBrowser('editor');
    const made = await editor.call('POST', `${owner}/notes`, { body: 'Reworded the title.' });
    expect(made.status).toBe(201);
    const note = (made.body as { data: { id: string; attachments: unknown[] } }).data;
    expect(note.attachments).toEqual([]);

    const listed = async (path: string): Promise<string[]> =>
      ((await editor.call('GET', `${path}/notes`)).body as { data: { id: string }[] }).data.map((entry) => entry.id);
    expect(await listed(owner)).toEqual([note.id]);
    expect(await listed(other)).toEqual([]);

    expect((await editor.call('DELETE', `${owner}/notes/${note.id}`)).status).toBe(204);
    expect(await listed(owner)).toEqual([]);
    expect((await editor.call('POST', `${owner}/notes/${note.id}/restore`)).status).toBe(200);
    expect(await listed(owner)).toEqual([note.id]);
  });

  it('refuses a note without text or a file, and a write from a viewer', async () => {
    const empty = await mockBrowser('editor').call('POST', `${owner}/notes`, { body: '  ' });
    expect(empty.status).toBe(422);
    const viewer = await mockBrowser('viewer').call('POST', `${owner}/notes`, { body: 'x' });
    expect(viewer.status).toBe(403);
    expect((await mockBrowser('viewer').call('GET', `${owner}/notes`)).status).toBe(200);
  });
});
