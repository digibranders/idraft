/** The five tabs of the Site footprint page, in the order of the tab row. Each is a route; the Overview is the index (WP-79 D-1). */
export const FOOTPRINT_TABS = ['overview', 'pages', 'prompts', 'competition', 'first-party'] as const;
export type FootprintTab = (typeof FOOTPRINT_TABS)[number];

/** The path of a tab below the page's own, `''` for the Overview. */
export const tabPath = (tab: FootprintTab): '' | `/${string}` => (tab === 'overview' ? '' : `/${tab}`);
