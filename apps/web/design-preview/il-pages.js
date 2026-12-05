/* global document, URL */
/**
 * Pages > All pages: the inventory of the site, one row per crawled address. It answers four questions about a page: is
 * it live, can Google index it, what does it earn and what is wrong with it. The link numbers (depth, linking pages,
 * anchors) are columns too, but they start hidden: they belong to Internal links. It follows the Keywords table:
 * toolbar, sticky header and first columns, select column, bulk bar, sort buttons and a footer line. A row opens the
 * page inspector (il-drawer.js). Exports `render(host)`, `exportRows()` and `shownPageIds()`.
 */
import { checkRow, downloadCsv, icon, popover, toast, BUTTON, BUTTON_PRIMARY, BUTTON_SM } from './perf-ui.js';
import { openDialog } from './kw-dialog.js';
import { el } from './prompts-parts.js';
import {
  WORKLISTS, SCOPE_MENU, activePages, addTag, alertTierText, allTags, anchorStats, applyTierSuggestion, avgRank, citationsOf, depth, dismissTierSuggestion,
  flagBadge, flags, ins, keywordsOf, number, outs, pageCsvRows, pageDelta, pct, pageById, plural,
  refresh, resetToRule, SCOPES, setFocus, setTier, sourceText, state, statusBadge, statusOf, tierBadge, tierBg, tierCode,
  tierIdOf, tierKeys, tierLabel, tierPosition, tierSuggestions, tiers, viewKeys, worklistCount,
} from './il-model.js';
import { openInspector } from './il-drawer.js';
import { searchPathOf } from './il-data.js';
import { issuesOf } from './issues-audit.js';
import { addPages, listPages, searchPageOf } from './perf-data.js';
import { monthTotals } from './perf-model.js';
import { na } from './tables.js';
import { WATCH_LIMIT } from './perf-add.js';

/** The panel fills the page and its table scrolls inside it (il.js gives such a tab the whole height). */
export const fills = true;

const HOST_URL = 'https://eventussecurity.com';
// A body cell of the app's table: bg-inherit takes the row's colour (hover and selected) the way group-hover does there
const CELL = 'border-b border-border-subtle bg-inherit px-3 align-middle text-left';
const PAGE_MIN = 300;
const PAGE_SIZES = [100, 200];

// id, label, width, sort key, header tooltip and the group the column belongs to. The order is the app's (LAYOUT of
// page-columns.tsx): the Page group, Indexing, Issues (only Flags: the Issues column waits for its seam), Search, AI, Links.
const COLUMNS = [
  { id: 'tier', group: 'Page', label: 'Tier', width: 96, sort: 'tier' },
  { id: 'status', group: 'Page', label: 'Status', width: 96, sort: 'status' },
  { id: 'tags', group: 'Page', label: 'Tags', width: 160 },
  { id: 'indexable', group: 'Indexing', label: 'Indexable', width: 160, sort: 'indexable' },
  { id: 'canonical', group: 'Indexing', label: 'Canonical', width: 160 },
  { id: 'sitemap', group: 'Indexing', label: 'In sitemap', width: 160 },
  { id: 'flags', group: 'Issues', label: 'Flags', width: 240 },
  { id: 'clicks', group: 'Search', label: 'Clicks', width: 120, sort: 'clicks', tip: 'Google Search clicks on this page in the last 28 days, from Search Console' },
  { id: 'impressions', group: 'Search', label: 'Impressions', width: 120, sort: 'impressions', tip: 'Google Search impressions of this page in the last 28 days, from Search Console' },
  { id: 'keywords', group: 'Search', label: 'Tracked keywords', width: 120, tip: 'Keywords tracked for this page in checknext rank tracking' },
  { id: 'avgRank', group: 'Search', label: 'Average rank today', width: 120, sort: 'avgRank', tip: 'Average rank of the tracked keywords that rank, from checknext rank tracking. Today’s numbers, whichever crawl is in view.' },
  { id: 'tracked', group: 'Search', label: 'Tracked', width: 120 },
  { id: 'citations', group: 'AI', label: 'AI citations today', width: 120, sort: 'citations', tip: 'Answers from ChatGPT, Gemini and Google AI Mode that cited this page, last 28 days. Today’s numbers, whichever crawl is in view.' },
  { id: 'depth', group: 'Links', label: 'Depth', width: 120, sort: 'depth', tip: 'Fewest clicks from the home page over every followed link' },
  { id: 'linking', group: 'Links', label: 'Linking pages', width: 120, sort: 'linking', tip: 'Unique pages that link here, in the link scope chosen' },
  { id: 'fromTiers', group: 'Links', label: 'Linked from tiers', width: 128, tip: 'Linking pages by tier, in the link scope chosen' },
  { id: 'outlinks', group: 'Links', label: 'Outlinks', width: 96, sort: 'outlinks', tip: 'Unique pages this page links to, in the link scope chosen' },
  { id: 'change', group: 'Links', label: 'Change', width: 120, sort: 'change', tip: 'Editorial links in, compared with the previous crawl' },
  { id: 'toT1', group: 'Links', label: 'Outlinks to T1', width: 120 },
  { id: 'broken', group: 'Links', label: 'Broken outlinks', width: 120 },
  { id: 'redirects', group: 'Links', label: 'Links to redirects', width: 120 },
  { id: 'nonIndexable', group: 'Links', label: 'Links to non-indexable pages', width: 120 },
  { id: 'topAnchor', group: 'Links', label: 'Top anchor', width: 160 },
  { id: 'anchors', group: 'Links', label: 'Anchors', width: 160, sort: 'anchors', tip: 'Distinct anchor texts of the editorial links in, and how many of them are generic' },
  { id: 'anchorMatch', group: 'Links', label: 'Anchor matches keyword', width: 160, tip: 'Whether an editorial anchor contains one of the tracked keywords' },
];
const COLUMN_GROUPS = ['Page', 'Indexing', 'Issues', 'Search', 'AI', 'Links'];
// What the table starts with (DEFAULT_SHOWN of page-columns.tsx): Page, Tier, Status, Indexable, Flags and Clicks. Eventus has
// Search Console connected, so the Monitoring seam is filled and Tracked joins them; the Issues column is not available yet.
const DEFAULT_COLUMNS = ['tier', 'status', 'indexable', 'flags', 'clicks', 'tracked'];
state.hidden = new Set(COLUMNS.filter((column) => !DEFAULT_COLUMNS.includes(column.id)).map((column) => column.id));

const EMPTY_WORKLIST = {
  indexable: ['No indexable pages', 'No page of this crawl can be indexed by Google.'],
  notIndexable: ['No pages that are not indexable', 'Every live page of this crawl can be indexed by Google.'],
  redirects: ['No redirects', 'No address of this crawl redirects to another page.'],
  errors: ['No error pages', 'No address of this crawl returns an error.'],
  withIssues: ['No pages with issues', 'The crawl found no problem on any page.'],
  untiered: ['Every page has a tier', 'Pages without a tier are listed here so you can sort them into T1 to T4.'],
  tracked: ['No page is tracked yet', 'Select pages in the table and choose Track in Monitoring to follow them month by month.'],
  notInSitemap: ['No indexable page is missing from the sitemap', 'Every page that can be indexed is listed in the sitemap.'],
  sitemapNotLive: ['The sitemap lists only live pages', 'No address in the sitemap redirects or returns an error.'],
  unreachable: ['Every live page can be reached by links', 'A visitor can get from the home page to every live page by following links.'],
  reachable: ['No live page can be reached by links', 'No live page of this crawl can be reached from the home page by following links.'],
  inSitemapIndexable: ['No indexable page is in the sitemap', 'The sitemap lists none of the pages that can be indexed.'],
  clientErrors: ['No client errors', 'No address of this crawl returns a 4xx error.'],
  serverErrors: ['No server errors', 'No address of this crawl returns a 5xx error.'],
  underlinked: ['No under-linked T1 pages', 'Every T1 page has at least 3 editorial linking pages and sits within 3 clicks of the home page.'],
  orphans: ['No orphans', 'Every page has at least one internal link pointing to it.'],
  editorialOrphans: ['No editorial orphans', 'Every page is linked from at least one editorial link, not only from menus or related blocks.'],
  deepAuto: ['No pages deep only through previous and next', 'Every page can be reached without relying on previous and next links.'],
  brokenLinks: ['No broken or redirected links', 'No page links to a 4xx page or through a redirect.'],
  toNonIndexable: ['No links to non-indexable pages', 'Every internal link points to an indexable page.'],
  get lostLinks() {
    return [`No lost editorial links to ${alertTierText()}`, `No editorial links to ${alertTierText()} pages were lost since the last crawl.`];
  },
  weakOutlinks: ['No T1 pages linking out to weak pages', 'Every T1 page sends most of its links to pages that can rank.'],
};

const PAGER_BUTTON = 'inline-flex size-control-sm shrink-0 items-center justify-center rounded-md border border-border bg-surface text-foreground hover:bg-surface-hover disabled:text-foreground-disabled disabled:hover:bg-surface';

function pagerButton(iconName, label, direction, disabled) {
  const node = el('button', PAGER_BUTTON);
  node.type = 'button';
  node.setAttribute('aria-label', label);
  node.disabled = disabled;
  node.dataset.pager = direction;
  node.append(icon(iconName, 'size-icon-sm'));
  return node;
}

/** "100 per page", the app's footer select. */
function pageSizeSelect() {
  const node = el('button', 'flex h-control-sm w-[124px] cursor-default items-center justify-between gap-2 rounded-md border border-border bg-surface px-2 text-left type-body text-foreground hover:bg-surface-hover aria-expanded:bg-surface-selected');
  node.type = 'button';
  node.setAttribute('aria-label', 'Rows per page');
  node.append(el('span', 'min-w-0 truncate', `${pageSize} per page`), icon('chevron-down', 'size-icon-sm shrink-0 text-foreground-muted'));
  popover(node, (panel, api) => {
    panel.classList.add('p-1', 'flex', 'flex-col');
    PAGE_SIZES.forEach((size) => {
      const item = el('button', ITEM);
      item.type = 'button';
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(size === pageSize));
      item.append(el('span', 'flex-1 truncate', `${size} per page`), size === pageSize ? icon('check', 'size-icon-sm text-primary-text') : el('span', 'size-4'));
      item.addEventListener('click', () => {
        api.close();
        pageSize = size;
        pageIndex = 0;
        refresh();
      });
      panel.append(item);
    });
  }, { label: 'Rows per page' });
  return node;
}

let typing = false;
// Focus after a re-render: set before refresh(), used by the tab's render. A data-restore value, or `more:<index>`
// for the first row a "Show more" button added.
let restore = null;
export const setRestore = (key) => {
  restore = key;
};
export function applyRestore(root) {
  const key = restore;
  restore = null;
  if (!key) return;
  const node = key.startsWith('more:') ? root.querySelectorAll('tr[data-page]')[Number(key.slice(5))]?.querySelector('button, a') : root.querySelector(`[data-restore="${key}"]`);
  node?.focus();
}
let lastPicked = null;
let currentList = [];
let shownList = [];
let pageSize = PAGE_SIZES[0];
let pageIndex = 0;
// The table's density (the Density menu): compact is the app's default
let density = 'compact';
let viewKey = '';

// -------------------------------------------------------------------------------------------------
// Filters

/** The section of the site a page is in: its first folder, or "/" for a page at the top level. */
const folderOf = (page) => {
  const parts = page.path.split('/').filter(Boolean);
  return parts.length > 1 ? `/${parts[0]}/` : '/';
};

const FILTER_FIELDS = {
  tier: { label: 'Tier', values: () => [...tiers.map((tier) => [tier.id, tierLabel(tier.id)]), ['none', 'Untiered']], test: (page, value) => (value === 'none' ? tierIdOf(page) === null : tierIdOf(page) === value) },
  tag: { label: 'Tag', values: () => allTags().map((tag) => [tag, tag]), test: (page, value) => page.tags.includes(value) },
  // SEO work is done by section of the site: the folders, the biggest first
  folder: {
    label: 'Folder',
    values: () => {
      const counts = new Map();
      activePages().forEach((page) => counts.set(folderOf(page), (counts.get(folderOf(page)) ?? 0) + 1));
      return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 40).map(([folder]) => [folder, folder]);
    },
    test: (page, value) => folderOf(page) === value,
  },
  // Every status the crawl found, so a 403 or a 500 can be filtered like a 404
  status: { label: 'Status', values: () => [...new Set(activePages().map((page) => page.status))].sort((a, b) => a - b).map((status) => [String(status), String(status)]), test: (page, value) => String(page.status) === value },
  // The same answer as the column and the view: a redirect or an error page cannot be indexed, whatever its tags say
  indexable: { label: 'Indexable', values: () => [['yes', 'Yes'], ['no', 'No']], test: (page, value) => (value === 'yes') === indexability(page).ok },
  flag: {
    label: 'Link flag',
    values: () => [...new Map(activePages().flatMap((page) => flags(page)).map((flag) => [flag.key, flag.label]))],
    test: (page, value) => flags(page).some((flag) => flag.key === value),
  },
};

const matchesFilters = (page) => {
  const fields = [...new Set(state.filters.map((filter) => filter.field))];
  return fields.every((field) => state.filters.filter((filter) => filter.field === field).some((filter) => FILTER_FIELDS[field].test(page, filter.value)));
};

// -------------------------------------------------------------------------------------------------
// Order

const tierRank = (page) => (tierIdOf(page) ? tierPosition(tierIdOf(page)) : 99);
const SORT = {
  page: (page) => page.path,
  tier: tierRank,
  status: (page) => page.status,
  depth: (page) => depth[page.id] ?? 1000,
  linking: (page) => ins(page.id, state.scope).length,
  outlinks: (page) => outs(page.id, state.scope).length,
  clicks: (page) => (page.status === 200 ? monthTotals(searchPageOf(page.path).id).clicks : -1),
  impressions: (page) => (page.status === 200 ? monthTotals(searchPageOf(page.path).id).impressions : -1),
  indexable: (page) => (indexability(page).ok ? 0 : 1),
  tracked: (page) => (isTracked(page) ? 1 : 0),
  change: (page) => pageDelta(page.id).editorialIn ?? 0,
  keywords: (page) => keywordsOf(page.id).length,
  avgRank: (page) => avgRank(page.id) ?? 1000,
  citations: (page) => citationsOf(page.id).total,
  anchors: (page) => anchorStats(page.id).distinct,
};

function visiblePages() {
  const list = state.worklist ? (INVENTORY_VIEWS.find((candidate) => candidate.key === state.worklist) ?? WORKLISTS.find((candidate) => candidate.key === state.worklist)) : null;
  const query = searchPathOf(state.search).toLowerCase();
  const items = activePages()
    .filter((page) => !list || list.test(page))
    .filter(matchesFilters)
    .filter((page) => !query || page.path.toLowerCase().includes(query) || page.title.toLowerCase().includes(query));
  const { key, dir } = state.sort;
  const read = SORT[key] ?? SORT.tier;
  const sign = dir === 'asc' ? 1 : -1;
  return items.sort((a, b) => (read(a) > read(b) ? sign : read(a) < read(b) ? -sign : ins(b.id, 'editorial').length - ins(a.id, 'editorial').length));
}

export const shownPageIds = () => visiblePages().map((page) => page.id);

/** The shared export rows plus the columns only this table has. */
function csvRows(list) {
  const [header, ...rows] = pageCsvRows(list, state.scope);
  return [
    [...header, 'Distinct anchors (editorial)', 'Generic anchor share', 'Anchor matches keyword'],
    ...rows.map((row, index) => {
      const anchors = anchorStats(list[index].id);
      return [...row, anchors.distinct, anchors.total ? pct(anchors.genericShare) : '', anchors.matchesKeyword === null ? 'Not known' : anchors.matchesKeyword ? 'Yes' : 'No'];
    }),
  ];
}
export const exportRows = () => csvRows(visiblePages());

// -------------------------------------------------------------------------------------------------
// Cells

const muted = (text) => el('span', 'type-table text-foreground-tertiary', text);
const numeric = (text) => el('span', 'type-table num text-foreground', text);

function td(content) {
  const cell = el('td', CELL);
  if (content) cell.append(content);
  return cell;
}

function fromTiers(page) {
  const counts = tierKeys().map((key) => [key, ins(page.id, state.scope).filter((link) => tierIdOf(pageById(link.from)) === key).length]);
  const total = counts.reduce((sum, [, count]) => sum + count, 0);
  if (total === 0) return muted('None');
  const text = counts.filter(([, count]) => count > 0).map(([key, count]) => `${tierCode(key)}: ${count}`).join(', ');
  const bar = el('span', 'flex h-2 w-16 overflow-hidden rounded-2xs bg-surface-subtle');
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', `Linking pages by tier. ${text}`);
  bar.title = text;
  counts.filter(([, count]) => count > 0).forEach(([key, count]) => {
    const part = el('span', tierBg(key));
    part.style.flexGrow = String(count);
    bar.append(part);
  });
  return bar;
}

const REASON_TEXT = { canonical: 'canonical elsewhere', noindex: 'noindex', blocked: 'blocked by robots.txt' };

/** Whether Google may index the page, with the reason when it may not. Only a live page can be indexed. */
function indexability(page) {
  if (page.status === 200) return page.indexable ? { ok: true, text: 'Yes' } : { ok: false, text: `No, ${REASON_TEXT[page.reason] ?? (page.reason || 'not indexable')}` };
  return { ok: false, text: page.status >= 300 && page.status < 400 ? 'No, redirects' : 'No, error page' };
}

/** The crawled page's own path when it names itself as canonical, else the path it names. */
function canonicalText(page) {
  if (!page.canonical) return 'This page';
  try {
    const path = new URL(page.canonical).pathname;
    return path === page.path ? 'This page' : path;
  } catch {
    return page.canonical;
  }
}

/** Whether the page is in Monitoring: the Search Console list under the other Pages tab. */
const isTracked = (page) => listPages().some((entry) => entry.path === page.path);

/** The views of the inventory: what the site is made of. The link worklists follow them in the same menu. */
const INVENTORY_VIEWS = [
  { key: 'indexable', label: 'Indexable', test: (page) => indexability(page).ok },
  { key: 'notIndexable', label: 'Not indexable', test: (page) => page.status === 200 && !page.indexable },
  { key: 'redirects', label: 'Redirects', test: (page) => page.status >= 300 && page.status < 400 },
  { key: 'errors', label: 'Error pages', test: (page) => page.status >= 400 },
  { key: 'withIssues', label: 'With issues', test: (page) => issuesOf(page.id).total > 0 },
  { key: 'untiered', label: 'Untiered', test: (page) => tierIdOf(page) === null },
  { key: 'tracked', label: 'Tracked', test: (page) => isTracked(page) },
  // The ways into the list from the cards of Pages > Overview
  { key: 'notInSitemap', label: 'Missing from the sitemap', test: (page) => page.status === 200 && page.indexable && !page.inSitemap },
  { key: 'sitemapNotLive', label: 'In the sitemap, not live', test: (page) => page.inSitemap && page.status !== 200 },
  { key: 'unreachable', label: 'Not reachable by links', test: (page) => page.status === 200 && depth[page.id] === undefined },
  { key: 'reachable', label: 'Reachable by links', test: (page) => page.status === 200 && depth[page.id] !== undefined },
  { key: 'inSitemapIndexable', label: 'Indexable and in the sitemap', test: (page) => page.status === 200 && page.indexable && page.inSitemap },
  { key: 'clientErrors', label: 'Client errors (4xx)', test: (page) => page.status >= 400 && page.status < 500 },
  { key: 'serverErrors', label: 'Server errors (5xx)', test: (page) => page.status >= 500 },
];
// A link in the address to one of these views is read back by il-model.js readQuery from its own list of keys
if (INVENTORY_VIEWS.some((view) => !viewKeys.has(view.key))) throw new Error('il-model.js viewKeys must name every inventory view of il-pages.js');

const FLAGS_SHOWN = 2;
// The app's words for the flags (internalLinks.flags): a page that errors is an "Error page"
const FLAG_WORDS = { notfound: 'Error page' };

/** The first two flags as badges and the rest as "+N" (page-columns.tsx); the full list is the cell's tooltip. */
function flagsCell(page) {
  const list = flags(page).map((flag) => ({ ...flag, label: FLAG_WORDS[flag.key] ?? flag.label }));
  if (list.length === 0) return muted('None');
  const wrap = el('span', 'flex flex-wrap items-center gap-1 py-1');
  list.slice(0, FLAGS_SHOWN).forEach((flag) => wrap.append(flagBadge(flag)));
  if (list.length > FLAGS_SHOWN) {
    wrap.append(el('span', 'num type-label text-foreground-tertiary', `+${list.length - FLAGS_SHOWN}`));
    wrap.title = list.map((flag) => flag.label).join(', ');
  }
  return wrap;
}

/** What the Indexable column says: "Indexable", or why not. A redirect has no answer of its own. */
function indexableText(page) {
  if (page.status === 200) return page.indexable ? 'Indexable' : ({ canonical: 'Canonical points elsewhere', noindex: 'noindex meta tag', blocked: 'Blocked by robots.txt' }[page.reason] ?? 'Not indexable');
  if (page.status === 404) return 'Not found (404)';
  return page.status >= 400 ? `Error (${page.status})` : null;
}

function topAnchor(page) {
  const text = anchorStats(page.id).top[0]?.text;
  return text ? el('span', 'type-table text-foreground truncate', `"${text}"`) : muted('Not known');
}

function chips(page) {
  if (page.tags.length === 0) return muted('None');
  const wrap = el('span', 'flex flex-wrap gap-1 py-1');
  page.tags.forEach((tag) => wrap.append(el('span', 'inline-flex h-badge items-center rounded-sm border border-border px-1.5 type-label text-foreground-secondary', tag)));
  return wrap;
}

function deltaCell(value, suffix = '') {
  if (value === null) return el('span', 'inline-flex h-badge items-center rounded-sm px-1.5 type-label whitespace-nowrap bg-surface-subtle text-foreground-secondary', 'New');
  if (value === 0) return el('span', 'type-table num text-foreground-tertiary', `0${suffix}`);
  return el('span', `type-table num ${value > 0 ? 'text-positive-text' : 'text-negative-text'}`, `${value > 0 ? '+' : '-'}${suffix ? Math.abs(value).toFixed(1) : Math.abs(value)}${suffix}`);
}

function citationsCell(page) {
  const { chatgpt, gemini, aimode, total } = citationsOf(page.id);
  const node = numeric(number(total));
  node.title = `ChatGPT ${chatgpt}, Gemini ${gemini}, AI Mode ${aimode} (28 days)`;
  return node;
}

function anchorsCell(page) {
  const stats = anchorStats(page.id);
  if (stats.total === 0) return muted('Not known');
  const share = Math.round(stats.genericShare * 100);
  return el('span', `type-table num truncate ${stats.genericShare > 0.5 ? 'text-warning-text' : 'text-foreground'}`, `${stats.distinct} distinct, ${share}% generic`);
}

function anchorMatchCell(page) {
  const { matchesKeyword } = anchorStats(page.id);
  return matchesKeyword === null ? muted('Not known') : el('span', 'type-table text-foreground', matchesKeyword ? 'Yes' : 'No');
}

function cellFor(column, page) {
  const out = outs(page.id, 'all');
  const builders = {
    tier: () => {
      // A redirect cannot hold a tier, so it says what it is
      if (page.status >= 300 && page.status < 400 && page.redirect) return el('span', 'inline-flex h-badge shrink-0 items-center rounded-sm border border-neutral-border bg-neutral-subtle px-2 type-micro text-neutral-text', 'Redirect');
      const badge = tierBadge(tierIdOf(page));
      badge.title = `${tierLabel(tierIdOf(page))}. ${sourceText(page)}`;
      return badge;
    },
    status: () => statusBadge(page),
    depth: () => (depth[page.id] === undefined ? muted('Not reachable') : numeric(String(depth[page.id]))),
    linking: () => numeric(String(ins(page.id, state.scope).length)),
    fromTiers: () => fromTiers(page),
    outlinks: () => numeric(String(outs(page.id, state.scope).length)),
    clicks: () => (page.status === 200 ? numeric(number(monthTotals(searchPageOf(page.path).id).clicks)) : na('Only a page that returns 200 has search data')),
    flags: () => flagsCell(page),
    nonIndexable: () => numeric(String(out.filter((link) => pageById(link.to).status === 200 && !pageById(link.to).indexable).length)),
    tags: () => chips(page),
    indexable: () => {
      const text = indexableText(page);
      return text === null ? muted('Not known') : el('span', 'block min-w-0 truncate', text);
    },
    canonical: () => el('span', 'block min-w-0 truncate', canonicalText(page)),
    tracked: () => (isTracked(page) ? el('span', 'type-table', 'Tracked') : muted('Not tracked')),
    sitemap: () => el('span', 'block min-w-0 truncate', page.inSitemap ? 'Yes' : 'No'),
    toT1: () => numeric(String(out.filter((link) => tierPosition(tierIdOf(pageById(link.to))) === 1).length)),
    broken: () => numeric(String(out.filter((link) => statusOf(link.to) >= 400).length)),
    redirects: () => numeric(String(out.filter((link) => statusOf(link.to) === 301).length)),
    topAnchor: () => topAnchor(page),
    impressions: () => (page.status === 200 ? numeric(number(monthTotals(searchPageOf(page.path).id).impressions)) : na('Only a page that returns 200 has search data')),
    change: () => deltaCell(pageDelta(page.id).editorialIn),
    keywords: () => numeric(String(keywordsOf(page.id).length)),
    avgRank: () => (avgRank(page.id) === null ? muted('Not known') : numeric(avgRank(page.id).toFixed(1))),
    citations: () => citationsCell(page),
    anchors: () => anchorsCell(page),
    anchorMatch: () => anchorMatchCell(page),
  };
  return td(builders[column.id]());
}

function checkbox(label, checked, indeterminate = false) {
  const box = el('input', 'size-4 rounded-sm accent-primary align-middle');
  box.type = 'checkbox';
  box.checked = checked;
  box.indeterminate = indeterminate;
  box.setAttribute('aria-label', label);
  return box;
}

function rowButton(iconName, label) {
  const node = el('button', 'size-control-sm shrink-0 rounded-md flex items-center justify-center text-foreground-tertiary opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-surface-hover hover:text-foreground');
  node.type = 'button';
  node.setAttribute('aria-label', label);
  node.append(icon(iconName, 'size-icon-sm'));
  return node;
}

function pageRow(page, columns) {
  const chosen = state.selected.has(page.id);
  const row = el('tr', `group cursor-default ${density === 'compact' ? 'h-row-compact' : 'h-row'} ${chosen ? 'bg-surface-selected' : 'bg-surface'} hover:bg-surface-hover`);
  row.dataset.page = page.id;
  const select = el('td', `${CELL} sticky left-0 z-(--z-pinned-cell) w-10 px-0 text-center`);
  const box = checkbox(`Select ${page.path}`, chosen);
  box.dataset.pick = page.id;
  select.append(box);
  // The page's title is the cell's tooltip, as in the app
  const name = el('th', `${CELL} sticky left-10 z-(--z-pinned-cell) font-normal`);
  name.scope = 'row';
  const line = el('span', 'relative flex min-w-0 items-center justify-between gap-1.5 bg-inherit');
  const lead = el('span', 'flex min-w-0 items-center gap-1.5');
  lead.append(el('span', 'block min-w-0 truncate text-foreground', page.path));
  // A redirect shares its path with the page it leads to, so it says where it points, muted, on the path's line
  const redirectsTo = page.status >= 300 && page.status < 400 && page.redirect ? pageById(page.redirect) : null;
  if (redirectsTo) lead.append(el('span', 'type-meta whitespace-nowrap text-foreground-secondary', `Redirects to ${redirectsTo.path}`));
  name.title = redirectsTo ? `Redirects to ${redirectsTo.path}` : page.title;
  const journey = el('button', 'inline-flex size-6 shrink-0 items-center justify-center rounded-md text-foreground-secondary hover:bg-surface-hover hover:text-foreground');
  journey.type = 'button';
  journey.setAttribute('aria-label', `Open ${page.path} in journey`);
  journey.dataset.journey = page.id;
  journey.append(icon('workflow', 'size-icon-sm'));
  const trailing = el('span', 'shrink-0');
  trailing.append(journey);
  line.append(lead, trailing);
  name.append(line);
  row.append(select, name, ...columns.map((column) => cellFor(column, page)));
  return row;
}

// -------------------------------------------------------------------------------------------------
// Header, empty states

/**
 * The options of a column, from the chevron that shows in its header while the pointer or focus is in it (DataTable's
 * header slot): sort both ways, and hide the column. The Page column stays, so it has no hide.
 */
function columnOptions(label, sortKey, columnId) {
  const wrap = el('span', 'pointer-events-none absolute top-1/2 right-0 -translate-y-1/2 bg-surface-subtle opacity-0 group-focus-within/header:pointer-events-auto group-focus-within/header:opacity-100 group-hover/header:pointer-events-auto group-hover/header:opacity-100');
  const chevron = el('button', 'relative inline-flex shrink-0 items-center justify-center gap-2 rounded-md border border-transparent bg-transparent size-6 px-0 text-foreground-secondary hover:bg-surface-hover hover:text-foreground active:bg-surface-selected aria-expanded:bg-surface-selected');
  chevron.type = 'button';
  chevron.setAttribute('aria-label', `${label} column options`);
  chevron.append(icon('chevron-down', 'shrink-0 size-icon-sm'));
  popover(chevron, (panel, api) => {
    panel.classList.add('p-1');
    const entry = (name, iconName, run) => {
      const node = el('button', 'flex h-8 w-full items-center gap-2 rounded-md px-2 type-body text-foreground text-left hover:bg-surface-hover focus-visible:bg-surface-hover');
      node.type = 'button';
      node.setAttribute('role', 'menuitem');
      node.append(icon(iconName, 'size-icon-sm text-foreground-tertiary'), el('span', 'flex-1 truncate', name));
      node.addEventListener('click', () => {
        api.close();
        run();
      });
      panel.append(node);
    };
    if (sortKey) {
      entry('Sort ascending', 'arrow-up-narrow-wide', () => {
        state.sort = { key: sortKey, dir: 'asc' };
        refresh();
      });
      entry('Sort descending', 'arrow-down-wide-narrow', () => {
        state.sort = { key: sortKey, dir: 'desc' };
        refresh();
      });
    }
    if (columnId) {
      entry('Hide column', 'eye-off', () => {
        state.hidden.add(columnId);
        refresh();
      });
    }
  }, { label: `${label} column options` });
  wrap.append(chevron);
  return wrap;
}

/** One header cell of the grouped header: `top` is where it sticks (top-0, or top-6 under a group label) and `rowSpan` 2 when it has no group label above it. */
function headerCell(column, { top = 'top-0', rowSpan = 1, last = false } = {}) {
  const th = el('th', `sticky ${top} z-(--z-table-header) border-b border-border bg-surface-subtle px-3 align-middle font-normal text-left ${last ? '' : 'border-r border-r-border-subtle'}`);
  th.scope = 'col';
  if (rowSpan > 1) th.rowSpan = rowSpan;
  if (column.tip) th.title = column.tip;
  const wrap = el('span', 'group/header relative flex min-w-0 items-center gap-1');
  const active = column.sort && state.sort.key === column.sort;
  const label = el('span', `truncate type-table-header ${active ? 'text-foreground' : ''}`, column.label);
  if (!column.sort) {
    wrap.append(label);
  } else {
    th.setAttribute('aria-sort', active ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
    const button = el('button', 'flex min-w-0 items-center gap-1 rounded-sm');
    button.type = 'button';
    button.dataset.sort = column.sort;
    button.append(label);
    if (active) button.append(icon(state.sort.dir === 'asc' ? 'arrow-up' : 'arrow-down', 'size-icon-sm shrink-0 text-foreground'));
    wrap.append(button);
  }
  wrap.append(columnOptions(column.label, column.sort, column.id));
  th.append(wrap);
  return th;
}

/** The two header rows of the app's grouped table: a group of two or more shown columns gets its label over them, a lone column spans both rows. */
function headerRows(columns) {
  const everything = [{ id: 'page', group: 'Page', label: 'Page', sort: 'page', width: null }, ...columns];
  const runs = [];
  everything.forEach((column) => {
    const run = runs[runs.length - 1];
    if (run && run.group === column.group) run.columns.push(column);
    else runs.push({ group: column.group, columns: [column] });
  });
  const lastId = everything[everything.length - 1].id;
  const top = el('tr', '');
  const sub = el('tr', 'h-row-header');
  const all = el('th', 'sticky top-0 left-0 z-(--z-sticky) border-b border-border border-r border-r-border-subtle bg-surface-subtle px-0 text-center align-middle font-normal');
  all.rowSpan = 2;
  top.append(all);
  runs.forEach((run) => {
    const spans = run.columns.length > 1;
    if (spans) {
      const group = el('th', 'sticky top-0 z-(--z-table-header) h-6 border-b border-border-subtle bg-surface-subtle px-3 text-left align-middle font-normal border-r border-r-border-subtle');
      group.colSpan = run.columns.length;
      group.scope = 'colgroup';
      group.append(el('span', 'block truncate type-table-header', run.group));
      top.append(group);
    }
    run.columns.forEach((column) => {
      const cell = column.id === 'page' ? pageHeaderCell(spans) : headerCell(column, { top: spans ? 'top-6' : 'top-0', rowSpan: spans ? 1 : 2, last: column.id === lastId });
      (spans ? sub : top).append(cell);
    });
  });
  return { top, sub, all };
}

function pageHeaderCell(spans) {
  const th = el('th', `sticky ${spans ? 'top-6' : 'top-0'} left-10 z-(--z-sticky) border-b border-border border-r border-r-border-subtle bg-surface-subtle px-3 align-middle font-normal text-left`);
  th.scope = 'col';
  if (!spans) th.rowSpan = 2;
  th.setAttribute('aria-sort', state.sort.key === 'page' ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
  const sortPage = el('button', 'flex min-w-0 items-center gap-1 rounded-sm');
  sortPage.type = 'button';
  sortPage.dataset.sort = 'page';
  sortPage.append(el('span', `truncate type-table-header ${state.sort.key === 'page' ? 'text-foreground' : ''}`, 'Page'));
  if (state.sort.key === 'page') sortPage.append(icon(state.sort.dir === 'asc' ? 'arrow-up' : 'arrow-down', 'size-icon-sm shrink-0 text-foreground'));
  const wrap = el('span', 'group/header relative flex min-w-0 items-center gap-1');
  wrap.append(sortPage, columnOptions('Page', 'page', null));
  th.append(wrap);
  return th;
}

function actionButton(label, run) {
  const node = el('button', 'h-control px-3 rounded-md border border-border bg-surface type-body-strong hover:bg-surface-hover');
  node.type = 'button';
  node.textContent = label;
  node.addEventListener('click', run);
  return node;
}

function emptyState(title, text, action) {
  const box = el('div', 'flex flex-col items-center gap-2 px-6 py-14 text-center');
  box.append(el('h3', 'type-section-title', title), el('p', 'type-body text-foreground-secondary max-w-md', text));
  if (action) box.append(action);
  return box;
}

// -------------------------------------------------------------------------------------------------
// Toolbar and bulk bar

const ITEM = 'w-full min-h-9 px-2 rounded-md flex items-center gap-2 type-body text-foreground text-left hover:bg-surface-hover focus-visible:bg-surface-hover';

function menuItem(panel, api, label, run, { checked, detail } = {}) {
  const node = el('button', ITEM);
  node.type = 'button';
  node.setAttribute('role', checked === undefined ? 'menuitem' : 'menuitemcheckbox');
  if (checked !== undefined) node.setAttribute('aria-checked', String(checked));
  node.append(el('span', 'flex-1 truncate', label));
  if (detail) node.append(el('span', 'type-label text-foreground-tertiary', detail));
  if (checked) node.append(icon('check', 'size-icon-sm text-primary-text'));
  node.addEventListener('click', () => {
    api.close();
    run();
  });
  panel.append(node);
  return node;
}

/** A compact toolbar button that opens a menu of radio items, instead of a native select. */
export function menuSelect(prefix, options, value, onChange, label) {
  const node = el('button', 'inline-flex h-control-sm shrink-0 items-center justify-center gap-2 rounded-md border border-border bg-surface px-2 whitespace-nowrap type-body-strong text-foreground hover:bg-surface-hover aria-expanded:bg-surface-selected');
  node.type = 'button';
  const current = options.find(([key]) => key === value)?.[1] ?? '';
  // The name is the visible text (WCAG label in name); `label` only names the popover
  node.setAttribute('aria-label', `${prefix}: ${current}`);
  node.dataset.restore = `menu:${prefix}`;
  node.append(el('span', '', `${prefix}: ${current}`), icon('chevron-down', 'size-icon-sm shrink-0 text-foreground-tertiary'));
  popover(node, (panel, api) => {
    panel.classList.add('p-1', 'flex', 'flex-col');
    options.forEach(([key, text]) => {
      // A key that starts with # is a heading that names the group of options under it
      if (key.startsWith('#')) {
        panel.append(el('p', 'px-2 pt-2 pb-1 type-label text-foreground-tertiary', text));
        return;
      }
      const item = el('button', ITEM);
      item.type = 'button';
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(key === value));
      item.append(el('span', 'flex-1 truncate', text), key === value ? icon('check', 'size-icon-sm text-primary-text') : el('span', 'size-4'));
      item.addEventListener('click', () => {
        api.close();
        setRestore(`menu:${prefix}`);
        onChange(key);
      });
      panel.append(item);
    });
  }, { label });
  return node;
}

/** The "New tag" field of the Add tag popovers: creates the tag in the workspace list, then hands it to `apply`. */
export function newTagForm(panel, apply) {
  const form = el('div', 'flex flex-col gap-1 border-t border-border-subtle p-1 mt-1');
  const row = el('div', 'flex items-center gap-1');
  const input = el('input', 'h-control-sm min-w-0 flex-1 px-2 rounded-md border border-border bg-surface type-body text-foreground placeholder:text-foreground-tertiary');
  input.type = 'text';
  input.placeholder = 'New tag';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', 'New tag');
  const error = el('p', 'type-meta text-negative-text');
  error.setAttribute('role', 'alert');
  error.hidden = true;
  const create = el('button', BUTTON_SM, 'Create');
  create.type = 'button';
  const submit = () => {
    const result = addTag(input.value);
    error.hidden = !result.error;
    error.textContent = result.error ?? '';
    if (result.tag) apply(result.tag);
  };
  create.addEventListener('click', submit);
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    submit();
  });
  input.addEventListener('input', () => {
    error.hidden = true;
  });
  row.append(input, create);
  form.append(row, error);
  panel.append(form);
}

function filterMenu(trigger) {
  popover(trigger, (panel, api) => {
    const fields = () => {
      panel.classList.add('p-1', 'flex', 'flex-col');
      panel.replaceChildren();
      Object.entries(FILTER_FIELDS).forEach(([key, spec]) => {
        const row = menuItem(panel, { close: () => {} }, spec.label, () => values(key));
        row.append(icon('chevron-right', 'size-icon-sm text-foreground-tertiary'));
      });
    };
    const values = (key) => {
      panel.replaceChildren();
      const back = el('button', `${ITEM} text-foreground-secondary`);
      back.type = 'button';
      back.append(icon('chevron-left', 'size-icon-sm'), el('span', '', FILTER_FIELDS[key].label));
      back.addEventListener('click', fields);
      panel.append(back);
      const options = FILTER_FIELDS[key].values();
      if (options.length === 0) panel.append(el('p', 'px-2 py-2 type-meta', 'No values to filter by.'));
      options.forEach(([value, label]) => {
        const has = state.filters.some((filter) => filter.field === key && filter.value === value);
        menuItem(panel, api, label, () => {
          state.filters = has ? state.filters.filter((filter) => !(filter.field === key && filter.value === value)) : [...state.filters, { field: key, value, label: `${FILTER_FIELDS[key].label}: ${label}` }];
          refresh();
        }, { checked: has });
      });
    };
    fields();
  }, { label: 'Add a filter' });
}

function columnsMenu(trigger) {
  popover(trigger, (panel, api) => {
    panel.classList.add('p-2', 'flex', 'flex-col', 'max-h-96', 'overflow-y-auto');
    // The columns by what they answer. The page itself is always there; the rest can be switched on and off.
    COLUMN_GROUPS.forEach((group) => {
      panel.append(el('p', 'px-2 pt-2 pb-1 type-label text-foreground-tertiary', group));
      COLUMNS.filter((column) => column.group === group).forEach((column) => panel.append(checkRow(column.label, !state.hidden.has(column.id), (on) => {
        if (on) state.hidden.delete(column.id);
        else state.hidden.add(column.id);
        refresh();
      })));
    });
    const reset = el('button', 'mt-2 h-control-sm rounded-md px-2 type-body text-link hover:bg-surface-hover text-left', 'Show the default columns');
    reset.type = 'button';
    reset.addEventListener('click', () => {
      api.close();
      state.hidden = new Set(COLUMNS.filter((column) => !DEFAULT_COLUMNS.includes(column.id)).map((column) => column.id));
      refresh();
    });
    panel.append(reset);
  }, { label: 'Columns' });
}

function toolButton(label, iconName, attach) {
  const node = el('button', 'inline-flex size-control-sm shrink-0 items-center justify-center rounded-md text-foreground-secondary hover:bg-surface-hover hover:text-foreground aria-expanded:bg-surface-selected');
  node.type = 'button';
  node.setAttribute('aria-label', label);
  node.title = label;
  node.append(icon(iconName, 'size-icon-sm'));
  attach(node);
  return node;
}

/** The Density menu of the table toolbar: Comfortable, or Compact (the default). */
function densityMenu(trigger) {
  popover(trigger, (panel, api) => {
    panel.classList.add('p-1', 'flex', 'flex-col');
    panel.append(el('p', 'px-2 pt-2 pb-1 type-label text-foreground-tertiary', 'Density'));
    [['default', 'Comfortable'], ['compact', 'Compact (default)']].forEach(([key, text]) => {
      const item = el('button', ITEM);
      item.type = 'button';
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(key === density));
      item.append(el('span', 'flex-1 truncate', text), key === density ? icon('check', 'size-icon-sm text-primary-text') : el('span', 'size-4'));
      item.addEventListener('click', () => {
        api.close();
        density = key;
        refresh();
      });
      panel.append(item);
    });
  }, { label: 'Density' });
}

function filterRow() {
  const row = el('div', 'flex items-start gap-4');
  const inner = el('div', 'flex min-w-0 flex-1 items-center gap-2 flex-wrap');
  const add = el('button', 'inline-flex h-control-sm shrink-0 items-center justify-center gap-2 rounded-md border border-transparent bg-transparent px-2 type-body-strong text-foreground-secondary hover:bg-surface-hover aria-expanded:bg-surface-selected');
  add.type = 'button';
  add.append(icon('plus', 'size-icon-sm'), el('span', '', 'Filter'));
  filterMenu(add);
  inner.append(add);
  state.filters.forEach((filter) => {
    const chip = el('button', 'h-control-sm pl-2 pr-1 rounded-md border border-border bg-surface flex items-center gap-1 whitespace-nowrap type-body text-foreground hover:bg-surface-hover');
    chip.type = 'button';
    chip.dataset.removeFilter = `${filter.field}:${filter.value}`;
    // Built when drawn, so a renamed or reordered tier shows its current name
    const label = `${FILTER_FIELDS[filter.field].label}: ${FILTER_FIELDS[filter.field].values().find(([value]) => value === filter.value)?.[1] ?? filter.value}`;
    chip.setAttribute('aria-label', `Remove filter ${label}`);
    chip.append(el('span', '', label), icon('x', 'size-icon-sm text-foreground-tertiary'));
    inner.append(chip);
  });
  if (state.filters.length > 0) {
    const clear = el('button', 'type-body text-link hover:underline');
    clear.type = 'button';
    clear.dataset.clearFilters = '';
    clear.textContent = 'Clear filters';
    inner.append(clear);
  }
  row.append(inner);
  return row;
}

function toolbar(items) {
  const bar = el('div', 'flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-subtle px-3 py-2');
  const search = el('label', 'flex h-control-sm w-64 items-center gap-2 rounded-md border border-border bg-surface px-2 has-[input:focus-visible]:focus-ring');
  const field = el('input', 'h-full min-w-0 flex-1 bg-transparent type-body text-foreground placeholder:text-foreground-tertiary outline-none');
  field.type = 'search';
  field.placeholder = 'Search pages';
  field.setAttribute('aria-label', 'Search pages');
  field.value = state.search;
  field.dataset.search = '';
  search.append(icon('search', 'size-icon shrink-0 text-foreground-tertiary'), field);
  const count = el('p', 'shrink-0 num type-meta whitespace-nowrap', plural(items.length, 'page'));
  const scope = menuSelect('Links', SCOPE_MENU, state.scope, (value) => {
    state.scope = value;
    refresh();
  }, 'Link scope');
  const right = el('div', 'ml-auto flex items-center gap-1');
  const suggestions = suggestionsButton();
  if (suggestions) right.append(suggestions);
  right.append(filterRow());
  // The link scope only changes the link columns, so it shows while one of them is on
  const linkColumnShown = ['linking', 'fromTiers', 'outlinks'].some((id) => !state.hidden.has(id));
  if (linkColumnShown) right.append(scope);
  const tools = el('div', 'flex items-center gap-1');
  tools.append(toolButton('Density', 'rows-3', densityMenu), toolButton('Columns', 'columns-3', columnsMenu));
  right.append(tools);
  bar.append(viewMenu(), search, count, right);
  return bar;
}

/**
 * The saved views in one menu, each with its count; views with nothing in them are left out. One control in the
 * toolbar instead of a row of chips above it: seven chips took two lines on a laptop and pushed the table down.
 */
function viewMenu() {
  const live = activePages();
  const inventory = INVENTORY_VIEWS.map((view) => [view, live.filter(view.test).length]).filter(([view, count]) => count > 0 || view.key === state.worklist);
  const linkProblems = WORKLISTS.map((list) => [list, worklistCount(list.key)]).filter(([list, count]) => count > 0 || list.key === state.worklist);
  const options = [
    ['', 'All pages'],
    ...inventory.map(([view, count]) => [view.key, `${view.label} (${number(count)})`]),
    ...(linkProblems.length > 0 ? [['#links', 'Link problems']] : []),
    ...linkProblems.map(([list, count]) => [list.key, `${list.label} (${number(count)})`]),
  ];
  return menuSelect('View', options, state.worklist ?? '', (key) => {
    state.worklist = key || null;
    state.selected.clear();
    refresh();
  }, 'View');
}

/** Opens the tier suggestions; absent when there are none. */
function suggestionsButton() {
  const suggested = tierSuggestions().length;
  if (suggested === 0) return null;
  const node = el('button', 'inline-flex h-control-sm shrink-0 items-center justify-center gap-2 rounded-md border border-border bg-surface px-2 whitespace-nowrap type-body-strong text-foreground hover:bg-surface-hover');
  node.type = 'button';
  node.dataset.restore = 'chip:tiers';
  node.append(icon('sparkles', 'size-icon-sm shrink-0'), el('span', '', 'Suggested tiers'), el('span', 'num type-body-strong', number(suggested)));
  node.addEventListener('click', openSuggestions);
  return node;
}

/** The dialog behind the "Tier suggestions" button: accept or dismiss one by one, or accept them all. */
function openSuggestions() {
  const frame = openDialog({
    title: 'Suggested tiers',
    description: 'checknext suggests a tier from Search Console clicks and tracked keyword ranks. Nothing changes until you accept.',
    width: 'lg',
    // Accepting every suggestion removes the Tier suggestions chip: focus the first view chip, or the search field
    onClose: () => (document.querySelector('[data-restore="chip:tiers"]') ?? document.querySelector('[data-restore^="chip:"]') ?? document.querySelector('input[aria-label="Search pages"]'))?.focus(),
  });
  const th = (label, align = 'text-left') => {
    const node = el('th', `border-b border-border bg-surface-subtle px-3 py-2 type-table-header text-foreground-tertiary font-normal ${align}`, label);
    node.scope = 'col';
    return node;
  };
  const cell = (...content) => {
    const node = el('td', 'border-b border-border-subtle px-3 py-2 align-top');
    node.append(...content);
    return node;
  };
  const draw = () => {
    const rows = tierSuggestions();
    frame.body.replaceChildren();
    frame.footer.replaceChildren();
    if (rows.length === 0) {
      frame.body.append(el('p', 'type-body text-foreground-secondary py-6 text-center', 'No suggestions: every page that looks important already has a tier.'));
    } else {
      const table = el('table', 'w-full border-collapse');
      table.setAttribute('aria-label', 'Suggested tiers');
      const head = el('tr');
      head.append(th('Page'), th('Now'), th('Suggested'), th('Why'), th('Actions', 'text-right'));
      const thead = el('thead');
      thead.append(head);
      const tbody = el('tbody');
      rows.forEach((row) => {
        const page = pageById(row.id);
        const tr = el('tr');
        const name = el('th', 'border-b border-border-subtle px-3 py-2 text-left align-top font-normal');
        name.scope = 'row';
        name.append(el('span', 'block type-table text-foreground', page.path), el('span', 'block type-label text-foreground-tertiary', page.title));
        const accept = el('button', BUTTON_SM, 'Accept');
        accept.type = 'button';
        accept.setAttribute('aria-label', `Accept ${tierCode(row.to)} for ${page.path}`);
        accept.addEventListener('click', () => {
          applyTierSuggestion(row.id);
          refresh();
          toast({ title: 'Tier set', description: `${page.path} is now ${tierCode(row.to)}`, tone: 'success' });
          draw();
        });
        const dismiss = el('button', BUTTON_SM, 'Dismiss');
        dismiss.type = 'button';
        dismiss.setAttribute('aria-label', `Dismiss the suggestion for ${page.path}`);
        dismiss.addEventListener('click', () => {
          dismissTierSuggestion(row.id);
          refresh();
          draw();
        });
        const actions = el('span', 'flex items-center justify-end gap-1');
        actions.append(accept, dismiss);
        tr.append(name, cell(tierBadge(row.from)), cell(tierBadge(row.to)), cell(el('span', 'type-body text-foreground-secondary', row.reasons.join('; '))), cell(actions));
        tbody.append(tr);
      });
      table.append(thead, tbody);
      frame.body.append(table);
      const all = el('button', BUTTON_PRIMARY, 'Accept all');
      all.type = 'button';
      all.addEventListener('click', () => {
        rows.forEach((row) => applyTierSuggestion(row.id));
        refresh();
        toast({ title: 'Tiers set', description: `${plural(rows.length, 'page')} got the suggested tier.`, tone: 'success' });
        frame.close();
      });
      frame.footer.append(all);
    }
    const close = el('button', BUTTON, 'Close');
    close.type = 'button';
    close.addEventListener('click', frame.close);
    frame.footer.append(close);
    (frame.body.querySelector('table button') ?? close).focus();
  };
  draw();
}

function bulkBar(items) {
  const chosen = items.filter((page) => state.selected.has(page.id));
  const ids = chosen.map((page) => page.id);
  const bar = el('div', 'flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 border-b border-border-subtle bg-primary-subtle');
  bar.append(el('span', 'type-body-strong text-primary-text', `${plural(chosen.length, 'page')} selected`));
  const trigger = (label, iconName, restoreKey) => {
    const node = el('button', `${BUTTON_SM} aria-expanded:bg-surface-selected`);
    node.type = 'button';
    if (restoreKey) node.dataset.restore = restoreKey;
    node.append(icon(iconName, 'size-icon-sm text-foreground-tertiary'), el('span', '', label));
    bar.append(node);
    return node;
  };
  const tierDone = (message) => {
    state.selected.clear();
    refresh();
    toast({ title: 'Tier set', description: message, tone: 'success' });
  };
  popover(trigger('Set tier', 'layers'), (panel, api) => {
    panel.classList.add('p-1', 'flex', 'flex-col');
    tiers.forEach((tier) => menuItem(panel, api, tierLabel(tier.id), () => {
      setTier(ids, tier.id);
      tierDone(`${plural(ids.length, 'page')} ${ids.length === 1 ? 'is' : 'are'} now ${tierLabel(tier.id)}.`);
    }, { detail: String(tierPosition(tier.id)) }));
    menuItem(panel, api, 'Untiered', () => {
      setTier(ids, null);
      tierDone(`${plural(ids.length, 'page')} ${ids.length === 1 ? 'is' : 'are'} now untiered.`);
    }, { detail: '0' });
    menuItem(panel, api, 'Reset to rule', () => {
      resetToRule(ids);
      tierDone(`${plural(ids.length, 'page')} went back to the tier their rule gives.`);
    });
  }, { label: 'Set tier' });
  const tagMenu = (label, iconName, add) => popover(trigger(label, iconName, add ? 'add-tag' : 'remove-tag'), (panel, api) => {
    panel.classList.add('p-1', 'flex', 'flex-col');
    const apply = (tag) => {
      api.close();
      chosen.forEach((page) => {
        page.tags = add ? [...new Set([...page.tags, tag])] : page.tags.filter((candidate) => candidate !== tag);
      });
      setRestore(add ? 'add-tag' : 'remove-tag');
      refresh();
      toast({ title: add ? 'Tag added' : 'Tag removed', description: `${tag} ${add ? 'added to' : 'removed from'} ${plural(ids.length, 'page')}.`, tone: 'success' });
    };
    allTags().forEach((tag) => menuItem(panel, { close: () => {} }, tag, () => apply(tag)));
    if (add) newTagForm(panel, apply);
  }, { label });
  tagMenu('Add tag', 'tag', true);
  tagMenu('Remove tag', 'tags', false);
  // Search Console only reports live pages, so only pages that return 200 can be tracked
  const track = trigger('Track in Monitoring', 'trending-up');
  track.addEventListener('click', () => {
    const live = chosen.filter((page) => page.status === 200);
    const fresh = live.filter((page) => !isTracked(page));
    // A project tracks up to WATCH_LIMIT pages: the rest of a big selection is left out, and the toast says how many
    const room = Math.max(0, WATCH_LIMIT - listPages().length);
    const outcomes = addPages(fresh.slice(0, room).map((page) => ({ path: page.path })));
    const added = outcomes.filter((outcome) => outcome.outcome === 'added').length;
    const already = live.length - fresh.length;
    const skipped = chosen.length - live.length;
    const overLimit = fresh.length - added;
    const parts = [added > 0 ? `${plural(added, 'page')} added` : null, already > 0 ? `${already} already tracked` : null, skipped > 0 ? `${skipped} skipped: not live` : null, overLimit > 0 ? `${overLimit} not added: the limit is ${WATCH_LIMIT} pages` : null].filter(Boolean);
    toast({ title: added > 0 ? 'Added to Monitoring' : 'Nothing added to Monitoring', description: `${parts.join(', ')}. Open the Monitoring tab to see them.`, tone: added > 0 ? 'success' : 'info' });
    state.selected.clear();
    refresh();
  });
  const journey = trigger('Open in journey', 'workflow');
  journey.disabled = ids.length !== 1;
  if (ids.length !== 1) journey.title = 'Select one page to open its journey';
  journey.addEventListener('click', () => {
    setFocus(ids[0]);
  });
  trigger('Export', 'download').addEventListener('click', () => {
    downloadCsv('internal-links-pages-selected.csv', csvRows(chosen));
  });
  const clear = el('button', 'ml-auto size-control-sm rounded-md flex items-center justify-center text-primary-text hover:bg-surface-hover');
  clear.type = 'button';
  clear.setAttribute('aria-label', 'Clear selection');
  clear.append(icon('x', 'size-icon'));
  clear.addEventListener('click', () => {
    state.selected.clear();
    refresh();
  });
  bar.append(clear);
  const note = allMatchingNote(items, chosen);
  if (note) bar.append(note);
  return bar;
}

/** "All 25 shown pages are selected. Select all 40 matching", then "All 40 matching pages are selected. Clear selection". */
function allMatchingNote(items, chosen) {
  if (items.length <= shownList.length) return null;
  const link = (label, run) => {
    const node = el('button', 'type-body-strong text-link hover:underline', label);
    node.type = 'button';
    node.addEventListener('click', run);
    return node;
  };
  const line = el('p', 'basis-full flex flex-wrap items-baseline gap-x-2 type-body text-primary-text');
  if (chosen.length === items.length) {
    line.append(`All ${number(items.length)} matching pages are selected.`, link('Clear selection', () => {
      state.selected.clear();
      refresh();
    }));
  } else if (shownList.every((id) => state.selected.has(id))) {
    line.append(`All ${number(shownList.length)} shown pages are selected.`, link(`Select all ${number(items.length)} matching`, () => {
      currentList.forEach((id) => state.selected.add(id));
      refresh();
    }));
  } else return null;
  return line;
}

// -------------------------------------------------------------------------------------------------
// Render and events

export function render(host) {
  const items = visiblePages();
  currentList = items.map((page) => page.id);
  // A new search, view or filter starts again at the first page of rows
  const key = JSON.stringify([state.search, state.worklist, state.filters]);
  if (key !== viewKey) {
    viewKey = key;
    pageIndex = 0;
  }
  pageIndex = Math.min(pageIndex, Math.max(0, Math.ceil(items.length / pageSize) - 1));
  const offset = pageIndex * pageSize;
  shownList = currentList.slice(offset, offset + pageSize);
  // Selection only keeps pages that are still in the table
  state.selected.forEach((id) => {
    if (!currentList.includes(id)) state.selected.delete(id);
  });
  const columns = COLUMNS.filter((column) => !state.hidden.has(column.id));
  const chosen = items.filter((page) => state.selected.has(page.id));
  // The panel fills the page and the table scrolls inside it with its header pinned, as on Keywords (template T2)
  const panel = el('div', 'flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface');
  const lead = chosen.length > 0 ? bulkBar(items) : toolbar(items);
  lead.classList.add('shrink-0');
  panel.append(lead);
  const scroller = el('div', 'relative isolate min-h-0 flex-1 overflow-auto');
  if (items.length === 0) {
    const list = state.worklist && state.filters.length === 0 && state.search === '' ? EMPTY_WORKLIST[state.worklist] : null;
    scroller.append(list
      ? emptyState(list[0], list[1], actionButton('Show all pages', () => {
          state.worklist = null;
          refresh();
        }))
      : emptyState('No pages match', 'Change the search, the view or the filters.', actionButton('Clear filters', () => {
          state.search = '';
          state.filters = [];
          state.worklist = null;
          refresh();
        })));
  } else {
    const table = el('table', 'table-fixed border-separate border-spacing-0 type-table');
    table.dataset.appType = '';
    // The Page column takes what the others leave, as in the app; the table is as wide as the panel or wider
    const fixed = 40 + columns.reduce((total, column) => total + column.width, 0);
    table.style.minWidth = `${fixed + PAGE_MIN}px`;
    table.style.width = '100%';
    table.setAttribute('aria-label', 'Pages');
    const widths = el('colgroup', '');
    [40, null, ...columns.map((column) => column.width)].forEach((width) => {
      const col = el('col', '');
      if (width) col.style.width = `${width}px`;
      widths.append(col);
    });
    const head = el('thead', '');
    const { top, sub, all } = headerRows(columns);
    const shownChosen = shownList.filter((id) => state.selected.has(id)).length;
    const box = checkbox('Select all shown pages', shownList.length > 0 && shownChosen === shownList.length, shownChosen > 0 && shownChosen < shownList.length);
    box.dataset.pick = 'all';
    all.append(box);
    head.append(top);
    if (sub.childElementCount > 0) head.append(sub);
    const body = el('tbody', '');
    shownList.forEach((id) => body.append(pageRow(pageById(id), columns)));
    table.append(widths, head, body);
    scroller.append(table);
  }
  panel.append(scroller);
  const foot = el('div', 'flex h-12 shrink-0 items-center gap-3 border-t border-border-subtle px-3');
  const range = items.length === 0 ? 'No pages' : `Showing ${number(offset + 1)} to ${number(offset + shownList.length)} of ${number(items.length)}`;
  foot.append(el('p', 'num type-meta', range));
  const pager = el('div', 'ml-auto flex items-center gap-2');
  pager.append(pageSizeSelect(), pagerButton('chevron-left', 'Previous page', 'prev', pageIndex === 0), pagerButton('chevron-right', 'Next page', 'next', offset + pageSize >= items.length));
  foot.append(pager);
  panel.append(foot);
  panel.addEventListener('click', onClick);
  panel.addEventListener('input', onInput);
  panel.addEventListener('keydown', onKey);
  host.append(panel);
  if (typing) {
    typing = false;
    const input = panel.querySelector('[data-search]');
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  applyRestore(panel);
}

function onInput(event) {
  if (event.target.dataset.search === undefined) return;
  typing = true;
  state.search = event.target.value;
  refresh();
}

function pick(box, shift) {
  const target = box.dataset.pick;
  if (target === 'all') {
    // Unticking clears the whole selection, including rows that "Select all matching" added beyond the shown ones
    if (box.checked) shownList.forEach((id) => state.selected.add(id));
    else state.selected.clear();
  } else if (shift && lastPicked && currentList.includes(lastPicked)) {
    const [from, to] = [currentList.indexOf(lastPicked), currentList.indexOf(target)].sort((a, b) => a - b);
    currentList.slice(from, to + 1).forEach((id) => (box.checked ? state.selected.add(id) : state.selected.delete(id)));
  } else if (box.checked) state.selected.add(target);
  else state.selected.delete(target);
  if (target !== 'all') lastPicked = target;
  refresh();
}

function onClick(event) {
  const target = event.target.closest('button, a, input, tr[data-page]');
  if (!target) return;
  if (target.matches('input[data-pick]')) return pick(target, event.shiftKey);
  const data = target.dataset;
  if (data.pager) {
    pageIndex += data.pager === 'next' ? 1 : -1;
    refresh();
  } else if (data.sort) {
    const same = state.sort.key === data.sort;
    const smaller = ['page', 'tier', 'depth', 'status', 'avgRank'].includes(data.sort);
    state.sort = { key: data.sort, dir: same ? (state.sort.dir === 'asc' ? 'desc' : 'asc') : smaller ? 'asc' : 'desc' };
    refresh();
  } else if (data.removeFilter) {
    state.filters = state.filters.filter((filter) => `${filter.field}:${filter.value}` !== data.removeFilter);
    refresh();
  } else if (data.clearFilters !== undefined) {
    state.filters = [];
    refresh();
  } else if (data.journey) {
    setFocus(data.journey);
  } else if (target.matches('tr[data-page]')) {
    openInspector(data.page);
  }
}

// Keys 1 to 8 set that tier on the selection and 0 clears it (spec 5.2)
function onKey(event) {
  if (state.selected.size === 0 || event.ctrlKey || event.metaKey || event.altKey) return;
  if (!/^[0-8]$/.test(event.key) || event.target.closest('input[type="search"], select, [role="dialog"]')) return;
  const tier = event.key === '0' ? null : tiers[Number(event.key) - 1];
  if (event.key !== '0' && !tier) return;
  event.preventDefault();
  const ids = [...state.selected];
  setTier(ids, tier ? tier.id : null);
  state.selected.clear();
  refresh();
  toast({ title: 'Tier set', description: `${plural(ids.length, 'page')} ${ids.length === 1 ? 'is' : 'are'} now ${tier ? tierLabel(tier.id) : 'untiered'}.`, tone: 'success' });
}
