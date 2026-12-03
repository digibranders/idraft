import type { FootprintState } from './state';
import type { FootprintProject, ScopeQuery } from '@/lib/site-footprint/queries';
import type { FootprintOverview } from '@/lib/site-footprint/types';

/** What a table tab needs to open its drawer and to keep the drawer's order. */
export interface DrawerLink {
  /** The id of the record open in the drawer, if its type is the one asked. */
  activeId: (type: DrawerType) => string | null;
  /** Opens a record; `opener` is where focus returns when the drawer closes. */
  open: (type: DrawerType, id: string, opener: HTMLElement | null) => void;
  /** The rows in the table's order, for the drawer's J and K and "i of n". */
  setOrder: (type: DrawerType, ids: readonly string[]) => void;
}
export type DrawerType = 'footprint-page' | 'footprint-prompt';

/** What every tab body gets from the screen: the project, the address state and the read of the page's scope. */
export interface TabContext {
  project: FootprintProject;
  workspaceSlug: string;
  projectSlug: string;
  state: FootprintState;
  set: (patch: Partial<FootprintState>) => void;
  /** The read of the Overview route for this scope: what every tab's state and sample note come from. */
  overview: FootprintOverview;
  /** The query values of the scope, as the reads send them. */
  scope: ScopeQuery;
  /** The domain of the project's own site. */
  ownSite: string;
  /** "you" for the own site, the domain for any other brand. */
  subject: string;
  /** Whether the brand in view is the own site. */
  own: boolean;
  /** The brand in view as a domain. */
  brand: string;
  drawer: DrawerLink;
}
