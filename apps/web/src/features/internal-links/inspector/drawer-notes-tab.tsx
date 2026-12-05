'use client';

import { useTranslations } from 'next-intl';
import { type ReactElement } from 'react';

import type { PageDrawerContext } from './page-drawer-context';
import { NotesTab } from '@/components/app/notes/notes-tab';
import { usePageNotesAdapter } from './page-notes-adapter';

export interface DrawerNotesTabProps {
  context: PageDrawerContext;
  urlId: string;
  /** The path of the page, which names the box. */
  path: string;
  /** The tab is open: only then are the notes asked for. */
  active: boolean;
}

/** The Notes tab of the page drawer (spec 9.7.3): the shared Notes tab, on the notes of one page. */
export function DrawerNotesTab({ context, urlId, path, active }: DrawerNotesTabProps): ReactElement {
  const t = useTranslations('pages.drawer.notes');
  const adapter = usePageNotesAdapter(context, urlId);
  return <NotesTab adapter={adapter} addLabel={t('addLabel', { path })} canNote={context.canNote} active={active} />;
}
