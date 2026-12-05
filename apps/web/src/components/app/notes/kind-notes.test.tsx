import { screen, waitFor, within } from '@testing-library/react';
import { useState, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NotesTab } from './notes-tab';
import { Inspector } from '@/components/app/inspector/inspector';
import { InspectorLayout } from '@/components/app/inspector/inspector-layout';
import { InspectorBody } from '@/components/app/inspector/inspector-tabs';
import { announce } from '@/lib/a11y/announcer';
import type { Role } from '@/lib/api/types';
import { keywordNoteFilesPath } from '@/lib/keywords/notes';
import { useKeywordNotesAdapter, usePromptNotesAdapter } from '@/lib/notes/adapters';
import { promptNoteFilesPath } from '@/lib/notes/prompt-notes';
import { clearAllNoteDrafts } from '@/lib/pages/note-drafts';
import { MOCK_WORKSPACE, mockUser } from '@/mocks/fixtures';
import { EVENTUS } from '@/mocks/internal-links-world';
import { SESSION_COOKIE } from '@/mocks/session';
import { axeWithNoteBox } from '@/test/axe-note-box';
import { server } from '@/test/msw';
import { renderWithProviders } from '@/test/render';

vi.mock('@/lib/a11y/announcer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/a11y/announcer')>()),
  announce: vi.fn(),
}));

const SCOPE = { workspaceId: MOCK_WORKSPACE.workspace_id, projectId: EVENTUS.project_id };
const FIRST = '0192f000-0000-7000-8000-000000000001';
const SECOND = '0192f000-0000-7000-8000-000000000002';

type Kind = 'keyword' | 'prompt';
const SUBJECT = { keyword: 'blue shoes', prompt: 'which crm suits a startup' } as const;

function KeywordTab({ id, canNote }: { id: string; canNote: boolean }): ReactElement {
  const adapter = useKeywordNotesAdapter(SCOPE, id, SUBJECT.keyword);
  return <NotesTab adapter={adapter} canNote={canNote} active />;
}

function PromptTab({ id, canNote }: { id: string; canNote: boolean }): ReactElement {
  const adapter = usePromptNotesAdapter(SCOPE, id, SUBJECT.prompt);
  return <NotesTab adapter={adapter} canNote={canNote} active />;
}

/** The tab inside the real inspector, with a button that steps to another keyword or prompt. */
function Harness({ kind, canNote = true }: { kind: Kind; canNote?: boolean }): ReactElement {
  const [id, setId] = useState(FIRST);
  return (
    <InspectorLayout
      inspector={
        <Inspector
          type={kind === 'keyword' ? 'keyword' : 'prompt'}
          header={{ title: SUBJECT[kind], typeLabel: 'Item', typeNoun: 'item' }}
          backLabel="Back"
          onClose={() => undefined}
          onStep={() => undefined}
        >
          <InspectorBody>
            {kind === 'keyword' ? <KeywordTab id={id} canNote={canNote} /> : <PromptTab id={id} canNote={canNote} />}
          </InspectorBody>
        </Inspector>
      }
    >
      <button type="button" onClick={() => setId(id === FIRST ? SECOND : FIRST)}>
        Other one
      </button>
    </InspectorLayout>
  );
}

const signIn = (role: Role): void => {
  document.cookie = `${SESSION_COOKIE}=mock.active.${mockUser(role).user_id}.${String(Date.now() + 600_000)}; Path=/; Secure`;
};
const box = (kind: Kind): Promise<HTMLElement> =>
  screen.findByRole('combobox', { name: `Add a note to ${SUBJECT[kind]}` });
const notes = (): HTMLElement[] =>
  within(screen.getByRole('list', { name: 'Notes, newest first' })).getAllByRole('listitem');

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('innerWidth', 1440);
  Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [] });
  clearAllNoteDrafts();
  signIn('editor');
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, 'getAnimations');
  server.events.removeAllListeners();
});

describe.each(['keyword', 'prompt'] as const)('the Notes tab of a %s', (kind) => {
  it('is the box alone while there are no notes, and the box has no accessibility violation', async () => {
    const { container } = renderWithProviders(<Harness kind={kind} />);
    await box(kind);
    expect(screen.queryByRole('list', { name: 'Notes, newest first' })).not.toBeInTheDocument();
    expect(screen.queryByText(/no notes/i)).not.toBeInTheDocument();
    expect(await axeWithNoteBox(container)).toHaveNoViolations();
  });

  it('adds a note, edits it, deletes it and brings it back with Undo', async () => {
    const { user } = renderWithProviders(<Harness kind={kind} />);
    await user.type(await box(kind), 'Moved the guide to the product page.');
    await user.click(screen.getByRole('button', { name: 'Add note' }));
    await waitFor(() => expect(notes()).toHaveLength(1));
    expect(within(notes()[0] as HTMLElement).getByText('Moved the guide to the product page.')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Edit note' }));
    const edit = screen.getByRole('combobox', { name: 'Edit your note' });
    await user.clear(edit);
    await user.type(edit, 'Moved the guide, then checked the title.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Moved the guide, then checked the title.')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Delete note' }));
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Notes, newest first' })).not.toBeInTheDocument());
    await user.click((await screen.findAllByRole('button', { name: 'Undo' }))[0] as HTMLElement);
    expect(await screen.findByText('Moved the guide, then checked the title.')).toBeVisible();
    expect(vi.mocked(announce).mock.calls.map((call) => call[0])).toContain('Note restored');
  });

  it('keeps the notes of one owner apart from another, and the text typed and not saved with its owner', async () => {
    const { user } = renderWithProviders(<Harness kind={kind} />);
    await user.type(await box(kind), 'Only for the first.');
    await user.click(screen.getByRole('button', { name: 'Add note' }));
    await waitFor(() => expect(notes()).toHaveLength(1));
    await user.type(await box(kind), 'A draft, not saved');

    await user.click(screen.getByRole('button', { name: 'Other one' }));
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Notes, newest first' })).not.toBeInTheDocument());
    expect(await box(kind)).toHaveValue('');

    await user.click(screen.getByRole('button', { name: 'Other one' }));
    await waitFor(() => expect(notes()).toHaveLength(1));
    expect(await box(kind)).toHaveValue('A draft, not saved');
  });

  it('offers no box to a viewer, and the slash commands of the box name only what a note of this kind can link', async () => {
    const { user, unmount } = renderWithProviders(<Harness kind={kind} />);
    await user.type(await box(kind), '/');
    const list = await screen.findByRole('listbox', { name: 'Suggestions' });
    expect(
      within(list)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual([expect.stringContaining('Link a page of the site'), expect.stringContaining("Put in today's date")]);
    unmount();

    renderWithProviders(<Harness kind={kind} canNote={false} />);
    await waitFor(() => expect(screen.queryByRole('combobox')).not.toBeInTheDocument());
  });
});

describe('the files of a note', () => {
  it('go to the note-attachments route of the keyword or of the prompt', () => {
    expect(keywordNoteFilesPath(SCOPE, FIRST)).toBe(
      `/api/v1/workspaces/${SCOPE.workspaceId}/projects/${SCOPE.projectId}/tracked-keywords/${FIRST}/note-attachments`,
    );
    expect(promptNoteFilesPath(SCOPE, FIRST)).toBe(
      `/api/v1/workspaces/${SCOPE.workspaceId}/projects/${SCOPE.projectId}/prompts/${FIRST}/note-attachments`,
    );
  });
});
