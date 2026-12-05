/**
 * The tabs of a page, as on Competitors: text tabs on a hairline, the current one underlined in the brand color. Every
 * page with views of its own uses these two pieces (Site footprint, Citations, Cannibalization, Issues, Pages, Internal
 * links, and the page drawer of Internal links), so the tabs look the same everywhere.
 *
 * `TAB_BAR` is the row (give it role="tablist"); `tabClass(on)` is one tab. A tab may hold a badge or an icon: the gap
 * between them is part of the class. The row scrolls sideways on a narrow screen, without a visible scrollbar.
 */
export const TAB_BAR = 'relative flex min-w-0 max-w-full shrink-0 gap-5 overflow-x-auto border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden';

export const tabClass = (on) =>
  `h-tab px-0.5 border-b-2 shrink-0 inline-flex items-center gap-1.5 whitespace-nowrap select-none focus-visible:focus-ring-inset ${
    on ? 'border-primary type-body-strong text-primary-text' : 'border-transparent type-body text-foreground-secondary hover:text-foreground'
  }`;

/** The page tabs as the app draws them (Tabs, underline): 24 px between tabs, no side padding. */
export const APP_TAB_BAR = TAB_BAR.replace('gap-5', 'gap-6');
export const appTabClass = (on) => tabClass(on).replace('px-0.5 ', '');
