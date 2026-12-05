'use client';

import { useTranslations } from 'next-intl';

import { useKeywordNoteWrites, useKeywordNotes, keywordNoteFilesPath } from '@/lib/keywords/notes';
import type { NotesAdapter } from '@/lib/notes/adapter';
import { promptNoteFilesPath, usePromptNoteWrites, usePromptNotes } from '@/lib/notes/prompt-notes';
import { useTeamAndPageSources } from '@/lib/notes/sources';
import type { NoteScope } from '@/lib/notes/writes';
import type { MentionKinds } from '@/lib/pages/note-mentions';
import { useNoteFileUploadTo } from '@/lib/pages/note-uploads';
import { projectPath } from '@/lib/routes/paths';

/**
 * Opens a page in the page drawer of Internal links, from the drawer of a keyword or a prompt. The address names the
 * workspace and the project first, and a full load is the way to another screen that needs no router in a test.
 */
function openPage(urlId: string): void {
  const [workspace, project] = window.location.pathname.split('/').filter(Boolean);
  if (workspace === undefined || project === undefined) return;
  const target = new URL(projectPath(workspace, project, '/seo/internal-links'), window.location.origin);
  target.searchParams.set('inspect', `page:${urlId}`);
  window.location.assign(target);
}

/** A keyword or a prompt note mentions teammates and pages: an issue belongs to a page, and a keyword is the owner. */
const TEAM_AND_PAGES: MentionKinds = ['page'];

/** The notes of a tracked keyword. `onChanged` says the count on the drawer's tab may have changed. */
export function useKeywordNotesAdapter(
  scope: NoteScope,
  trackedKeywordId: string,
  /** The keyword's text, which names the box. */
  keyword: string,
  onChanged?: () => void,
): NotesAdapter {
  const t = useTranslations('keywordNotes');
  return {
    scope,
    addLabel: t('addLabel', { keyword }),
    placeholder: t('placeholder'),
    loadFailed: t('loadFailed'),
    mentionKinds: TEAM_AND_PAGES,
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
export function usePromptNotesAdapter(
  scope: NoteScope,
  promptId: string,
  /** The prompt's text, which names the box. */
  text: string,
  onChanged?: () => void,
): NotesAdapter {
  const t = useTranslations('promptNotes');
  return {
    scope,
    addLabel: t('addLabel', { prompt: text }),
    placeholder: t('placeholder'),
    loadFailed: t('loadFailed'),
    mentionKinds: TEAM_AND_PAGES,
    draftId: `prompt:${promptId}`,
    useRead: (enabled) => usePromptNotes(scope, promptId, enabled),
    useWrites: () => usePromptNoteWrites(scope, promptId, onChanged),
    useUpload: () => useNoteFileUploadTo(promptNoteFilesPath(scope, promptId)),
    useSources: (query, enabled) => useTeamAndPageSources(scope, query, enabled),
    openPage,
    issueHref: () => null,
  };
}
