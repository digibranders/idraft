import { useTranslations } from 'next-intl';

import type { PageDrawerContext } from './page-drawer-context';
import type { NotesAdapter } from '@/lib/notes/adapter';
import { ALL_MENTION_KINDS } from '@/lib/pages/note-mentions';
import { useNoteSources } from '@/lib/pages/note-sources';
import { useNoteFileUpload } from '@/lib/pages/note-uploads';
import { usePageNoteWrites, usePageNotes } from '@/lib/pages/notes';

/** The notes of one page: read and written by its address, with the crawl in view for what a box can mention. */
export function usePageNotesAdapter(context: PageDrawerContext, urlId: string, path: string): NotesAdapter {
  const t = useTranslations('pages.drawer.notes');
  const { scope } = context;
  const view = { run: context.crawl.run, linkScope: context.linkScope };
  return {
    scope,
    draftId: urlId,
    addLabel: t('addLabel', { path }),
    placeholder: t('placeholder'),
    loadFailed: t('loadFailed'),
    mentionKinds: ALL_MENTION_KINDS,
    useRead: (enabled) => usePageNotes(scope, urlId, enabled),
    useWrites: () => usePageNoteWrites(scope, urlId),
    useUpload: () => useNoteFileUpload(scope, urlId),
    useSources: (query, enabled) => useNoteSources(scope, urlId, query, enabled, view),
    openPage: context.openPage,
    issueHref: context.hrefs.issueCheck,
  };
}
