import type { InspectorNavigation } from '@/components/app/inspector/inspector-header';
import type { SourceScope } from '@/lib/citations/types';
import type { FanoutFilters } from '@/lib/fanout';

/** What the drawer host gives every drawer of the page: the scope it reads in, how to step, tab and close. */
export interface DrawerBaseProps {
  source: SourceScope;
  /** The window and the platform every read of the page shares. */
  filters: FanoutFilters;
  /** The platform's label ("ChatGPT") and the project's time zone, for the words and dates of a drawer. */
  platform: string;
  timeZone: string;
  /** The badges of the drawer's header: the platform and the window, already worded. */
  scopeParts: readonly string[];
  stepping: {
    positionText: string | null;
    navigation: InspectorNavigation | null;
    onStep: ((direction: 'next' | 'previous') => void) | undefined;
  };
  /** The address's `itab`; `overview` (no tab given) is the first tab. */
  tab: string;
  onTabChange: (tab: string) => void;
  onClose: () => void;
  /** Opens the other drawer from inside this one. `ids` is the order the list in view shows, for J, K and "i of n". */
  open: DrawerOpeners;
}

export interface DrawerOpeners {
  /** `text` is the normalized text of the fan-out query; `ids` are `queryTargetId`s. */
  query: (text: string, ids?: readonly string[]) => void;
  prompt: (promptId: string, ids?: readonly string[]) => void;
}

export interface QueryDrawerProps extends DrawerBaseProps {
  /** The normalized text of the fan-out query in view. */
  text: string;
}

export interface PromptDrawerProps extends DrawerBaseProps {
  promptId: string;
}
