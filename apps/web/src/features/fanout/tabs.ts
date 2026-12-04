/** The four tabs of the Fan-out queries page, in the order of the tab row. Each is a route; Overview is the index. */
export const FANOUT_TABS = ['overview', 'queries', 'prompts', 'pages'] as const;
export type FanoutTab = (typeof FANOUT_TABS)[number];

/** The path of a tab below the page's own, `''` for the Overview. */
export const tabPath = (tab: FanoutTab): '' | `/${string}` => (tab === 'overview' ? '' : `/${tab}`);
