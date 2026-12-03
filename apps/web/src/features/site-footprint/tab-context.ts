import type { FootprintState } from './state';
import type { FootprintProject, ScopeQuery } from '@/lib/site-footprint/queries';
import type { FootprintOverview } from '@/lib/site-footprint/types';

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
}
