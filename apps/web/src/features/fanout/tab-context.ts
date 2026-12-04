import type { FanoutState } from './state';
import type { SourceScope } from '@/lib/citations/types';
import type { FanoutFilters, FanoutOverview } from '@/lib/fanout';

export type DrawerType = 'fanout-query' | 'fanout-prompt';

/** What a table tab needs to open its drawers and to keep the drawer's order. */
export interface DrawerLink {
  /** The id of the record open in the drawer, if its type is the one asked. */
  activeId: (type: DrawerType) => string | null;
  /** Opens a record: a `queryTargetId` for `fanout-query`, the prompt's id for `fanout-prompt`. `opener` is where focus returns. */
  open: (type: DrawerType, id: string, opener: HTMLElement | null) => void;
  /** The ids in the table's order, for the drawer's J and K and "i of n". Call from an effect. */
  setOrder: (type: DrawerType, ids: readonly string[]) => void;
}

/** What every tab body gets from the screen. */
export interface TabContext {
  source: SourceScope;
  workspaceSlug: string;
  projectSlug: string;
  /** The project's IANA zone: the days of the window are its days. */
  timeZone: string;
  /** The project's own domain, or `null` while it has none. */
  ownDomain: string | null;
  /** The address state: the search, the sort and the filters of the tabs. */
  state: FanoutState;
  set: (patch: Partial<FanoutState>) => void;
  /** The window and the one platform that shows its searches: what every read of the page names. */
  filters: FanoutFilters;
  /** The platform's label ("ChatGPT"), for the words of a tab. */
  platform: string;
  /** The labels of the enabled platforms that do not show their searches. */
  platformsWithout: readonly string[];
  /** The overview read for this window: the totals, `answers_not_stored` and `answers_truncated` every tab's notes need. */
  overview: FanoutOverview;
  drawer: DrawerLink;
}
