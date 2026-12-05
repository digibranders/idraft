'use client';

import { useParams, useRouter } from 'next/navigation';

import { useKeywordNoteWrites, useKeywordNotes, keywordNoteFilesPath } from '@/lib/keywords/notes';
import type { NotesAdapter } from '@/lib/notes/adapter';
import { promptNoteFilesPath, usePromptNoteWrites, usePromptNotes } from '@/lib/notes/prompt-notes';
import { useTeamAndPageSources } from '@/lib/notes/sources';
import type { NoteScope } from '@/lib/notes/writes';
import { useNoteFileUploadTo } from '@/lib/pages/note-uploads';
import { projectPath } from '@/lib/routes/paths';

/** Opens a page in the page drawer of Internal links, from the drawer of a keyword or a prompt. */
function useOpenPage(): (urlId: string) => void {
  const router = useRouter();
  const { workspace, project } = useParams<{ workspace: string; project: string }>();
  return (urlId) => {
    router.push(`${projectPath(workspace, project, '/seo/internal-links')}?inspect=page:${urlId}`);
  };
}

/** The notes of a tracked keyword. `onChanged` says the count on the drawer's tab may have changed. */
export function useKeywordNotesAdapter(
  scope: NoteScope,
  trackedKeywordId: string,
  onChanged?: () => void,
): NotesAdapter {
  const openPage = useOpenPage();
  return {
    scope,
    draftId: `keyword:${trackedKeywordId}`,
    useRead: (enabled) => useKeywordNotes(scope, trackedKeywordId, enabled),
    useWrites: () => useKeywordNoteWrites(scope, trackedKeywordId, onChanged),
    useUpload: () => useNoteFileUploadTo(keywordNoteFilesPath(scope, trackedKeywordId)),
    useSources: (query, enabled) => useTeamAndPageSources(scope, query, enabled),
    openPage,
    issueHref: () => null,
  };
}

/** The notes of a prompt. `onChanged` says the count on the drawer's tab may have changed. */
export function usePromptNotesAdapter(scope: NoteScope, promptId: string, onChanged?: () => void): NotesAdapter {
  const openPage = useOpenPage();
  return {
    scope,
    draftId: `prompt:${promptId}`,
    useRead: (enabled) => usePromptNotes(scope, promptId, enabled),
    useWrites: () => usePromptNoteWrites(scope, promptId, onChanged),
    useUpload: () => useNoteFileUploadTo(promptNoteFilesPath(scope, promptId)),
    useSources: (query, enabled) => useTeamAndPageSources(scope, query, enabled),
    openPage,
    issueHref: () => null,
  };
}
