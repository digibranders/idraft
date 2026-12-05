/* global document, window */
/**
 * The page drawer: one drawer for one page, opened from Pages > All pages, from Pages > Monitoring and from Issues.
 * Eight tabs, in the order the owner chose (Outline after Search; History and Notes last, added 2026-11-26 and 27):
 *   Overview  the page at a glance: chips, eight numbers, what needs attention, tier and tags
 *   Search    tracked keywords, then the Monitoring detail of the page (or a button to track it)
 *   Outline   the page's content as a search engine reads it: listing, headings, languages, sharing, structured data (il-outline.js)
 *   Issues    what the crawl found on this page, and how to fix it
 *   AI        answers that cited the page
 *   History   last edited, first seen, what changed in each crawl, Google's last crawl (il-history.js)
 *   Links     route from home, who links in, anchors, linking pages, outlinks, suggested links, changes
 * It steps through the list it was opened from and closes with Escape. Exports `openInspector`, `closeInspector`,
 * `redrawInspector` and `crawlPageOf`.
 */
import { BUTTON_SM, copyText, downloadCsv, icon, iconButton, popover, selectField, toast } from './perf-ui.js';
import { el } from './prompts-parts.js';
import { PLACEMENT_LABEL, activePages, allTags, currentCrawl, anchorStats, avgRank, citationsOf, crawlOrder, depth, flagBadge, flags, ins, isActiveLink, keywordsOf, links, number, outs, pageById, pageDelta, plural, refresh, resetToRule, routeFromHome, setFocus, setTier, sourceText, state, statusBadge, tierBadge, tierBg, tierCode, tierIdOf, tierKeys, tierLabel, tierOf, tiers, suggestedLinks, hasRelatedPages } from './il-model.js';
import { newTagForm, shownPageIds } from './il-pages.js';
import { CHECKS } from './issues-data.js';
import { issuesOf } from './issues-audit.js';
import { outlineTab } from './il-outline.js';
import { noteCount, notesTab } from './il-notes.js';
import { crawlDate, dateText, historyTab } from './il-history.js';
import { historyOf } from './history-data.js';
import { listPages, searchPageOf } from './perf-data.js';
import { createDetail } from './perf-detail.js';
import { pageModel, rangesOf, readState } from './perf-model.js';
import { APP_TAB_BAR, appTabClass } from './page-tabs.js';
import { GHOST, ICON_SM, PRIMARY, SECONDARY } from './kw-grouped-cells.js';

const HOST_URL = 'https://eventussecurity.com';
const LIST_LIMIT = 8;
// The order the owner chose (2026-11-26): what the page is, how it does in search, what is wrong, who cites it, how it is linked
const TABS = [['overview', 'Overview'], ['search', 'Search'], ['outline', 'Outline'], ['issues', 'Issues'], ['ai', 'AI'], ['links', 'Links'], ['history', 'History'], ['notes', 'Notes']];

const FLAG_TEXT = {
  notfound: 'The page returns 404. Links to it lead visitors and crawlers nowhere.',
  redirect: 'The page redirects to another URL. Link to the final page instead.',
  nonindexable: 'Search engines are told not to index this page, so it cannot rank.',
  orphan: 'No page links here, so crawlers can only find it through the sitemap or Search Console.',
  editorialOrphan: 'No editorial link points here. Only menus, footers or auto-generated blocks reach it.',
  deepAuto: "The blog's previous and next links are the only short way here: without them this page is far deeper or cannot be reached.",
  broken: 'This page links to a page that returns an error.',
  toRedirect: 'This page links to a URL that redirects. Update the link to the final URL.',
  fewLinks: 'A T1 page with fewer than 3 editorial linking pages. Add links from related pages.',
  genericAnchors: 'More than half of the editorial links use generic words such as click here, which tell search engines nothing about the page.',
};
const PLACEMENT_ORDER = ['content', 'auto_generated', 'navigation', 'footer', 'breadcrumb'];

let host = null;
// A data-restore value to focus after the next redraw of the same page (the control that caused it was rebuilt)
let restoreKey = null;
// The tab stays when you step to another page: you are reading the same thing on the next page
let activeTab = 'overview';
// The ids the drawer steps through: the list it was opened from. Null is the order of the All pages table.
let stepOrder = null;
// The Monitoring detail inside the Search tab, and the state of its period and filters for the page it shows
let embedded = null;
let searchState = null;
let searchFor = null;

function disposeEmbedded() {
  embedded?.dispose();
  embedded = null;
}

export function closeInspector() {
  disposeEmbedded();
  state.open = null;
  stepOrder = null;
  searchFor = null;
  host?.remove();
  host = null;
}

/**
 * Opens the drawer on a page. `tab` picks a tab (it keeps the last one otherwise) and `order` is a function that returns
 * the ids to step through; opening from a list passes it, stepping inside the drawer does not.
 */
export function openInspector(id, tab, order) {
  // A drawer opened fresh starts on the tab asked for, or on Overview; a click inside an open drawer keeps its tab
  if (tab) activeTab = tab;
  else if (!host) activeTab = 'overview';
  if (order) stepOrder = order;
  state.open = id;
  draw();
}

/** The crawled page behind a path of Monitoring (a live page of the crawl in view), or null when the crawl lacks it. */
export const crawlPageOf = (path) => activePages().find((page) => page.path === path && page.status === 200 && !page.redirect) ?? null;

export const redrawInspector = () => {
  if (state.open) draw();
};

// The icon of each card, as the app's InspectorSection draws it
const SECTION_ICON = { 'Needs attention': 'triangle-alert', About: 'info', Tier: 'layers', Flags: 'flag', Issues: 'triangle-alert', 'Linking pages by tier': 'list-tree', 'Linking pages by placement': 'list-tree', 'AI citations': 'sparkles', 'Search Console': 'globe', 'Tracked keywords': 'search', 'Changes since the last crawl': 'history', 'Anchor text pointing here': 'anchor' };
const sectionIcon = (title) => SECTION_ICON[title] ?? (/^(Linking pages|Outlinks)/.test(title) ? 'link-2' : null);

/** One card of the drawer body (the app's InspectorSection): surface, 1 px border, 8 px radius, a 48 px header with an icon, the title and one control. */
function section(title, ...children) {
  return sectionWith({ title }, ...children);
}

function sectionWith({ title, action }, ...children) {
  const wrap = el('section', 'rounded-lg border border-border bg-surface');
  const head = el('div', 'flex h-12 items-center gap-2 px-4');
  const name = sectionIcon(title);
  if (name) head.append(icon(name, 'size-icon shrink-0 text-foreground-tertiary'));
  const words = el('div', 'flex min-w-0 flex-1 items-baseline gap-2');
  words.append(el('h3', 'min-w-0 truncate type-subsection-title', title));
  head.append(words);
  if (action) {
    const slot = el('div', 'shrink-0');
    slot.append(action);
    head.append(slot);
  }
  const body = el('div', 'flex flex-col gap-2 px-4 pb-4');
  body.append(...children);
  wrap.append(head, body);
  return wrap;
}

const WARNING = 'bg-warning-subtle text-warning-text';
const muted = (text) => el('p', 'type-body text-foreground-tertiary', text);

// -------------------------------------------------------------------------------------------------
// Sections

function tagChip(page, tag) {
  const chip = el('span', 'inline-flex h-badge items-center gap-1 rounded-sm border border-border pl-1.5 pr-0.5 type-label text-foreground-secondary');
  const remove = el('button', 'size-4 rounded-xs flex items-center justify-center text-foreground-tertiary hover:bg-surface-hover hover:text-foreground');
  remove.type = 'button';
  remove.setAttribute('aria-label', `Remove tag ${tag}`);
  remove.append(icon('x', 'size-icon-xs'));
  remove.addEventListener('click', () => {
    page.tags = page.tags.filter((candidate) => candidate !== tag);
    restoreKey = 'add-tag';
    refresh();
  });
  chip.append(tag, remove);
  return chip;
}

function tierSection(page) {
  const current = tierIdOf(page);
  const choose = selectField([...tiers.map((tier) => [tier.id, tierLabel(tier.id)]), ['none', 'Untiered']], current ?? 'none', (value) => {
    setTier([page.id], value === 'none' ? null : value);
    restoreKey = 'tier-select';
    toast({ title: 'Tier set', description: `${page.path} is now ${value === 'none' ? 'untiered' : tierLabel(value)}.`, tone: 'success' });
    refresh();
  }, 'Tier of this page', 'w-full h-control');
  choose.dataset.restore = 'tier-select';
  const source = el('div', 'flex flex-wrap items-center gap-x-2');
  source.append(el('span', 'type-meta', sourceText(page)));
  if (tierOf(page).source === 'manual') {
    const reset = el('button', 'type-meta text-link hover:underline', 'Reset to rule');
    reset.type = 'button';
    reset.addEventListener('click', () => {
      resetToRule([page.id]);
      toast({ title: 'Tier reset', description: `${page.path} follows its rule again.`, tone: 'success' });
      refresh();
    });
    source.append(reset);
  }
  const tags = el('div', 'flex flex-wrap items-center gap-1.5');
  page.tags.forEach((tag) => tags.append(tagChip(page, tag)));
  const add = el('button', `${BUTTON_SM} aria-expanded:bg-surface-selected`);
  add.type = 'button';
  add.dataset.restore = 'add-tag';
  add.append(icon('plus', 'size-icon-sm text-foreground-tertiary'), el('span', '', 'Add tag'));
  popover(add, (panel, api) => {
    panel.classList.add('p-1', 'flex', 'flex-col');
    const apply = (tag) => {
      api.close();
      page.tags = [...new Set([...page.tags, tag])];
      restoreKey = 'add-tag';
      refresh();
    };
    const free = allTags().filter((tag) => !page.tags.includes(tag));
    if (free.length === 0) panel.append(el('p', 'px-2 py-2 type-meta', 'Every tag is already on this page.'));
    free.forEach((tag) => {
      const item = el('button', 'w-full min-h-9 px-2 rounded-md flex items-center type-body text-foreground text-left hover:bg-surface-hover focus-visible:bg-surface-hover', tag);
      item.type = 'button';
      item.addEventListener('click', () => apply(tag));
      panel.append(item);
    });
    newTagForm(panel, apply);
  }, { label: 'Add tag' });
  tags.append(add);
  if (page.tags.length === 0) tags.prepend(el('span', 'type-meta', 'No tags'));
  return section('Tier', choose, source, tags);
}

function metricStrip(page) {
  const editorial = ins(page.id, 'editorial').length;
  const all = ins(page.id, 'all').length;
  const items = [
    ['Depth', depth[page.id] === undefined ? 'Not reachable' : String(depth[page.id]), null],
    ['Links in', String(editorial), `editorial, ${all} in all`],
    ['Links out', String(outs(page.id, 'editorial').length), `editorial, ${outs(page.id, 'all').length} in all`],
  ];
  const row = el('dl', 'grid grid-cols-3 rounded-md border border-border');
  items.forEach(([label, value, note], index) => {
    const item = el('div', `flex min-w-0 flex-col px-2 py-2 ${index < items.length - 1 ? 'border-r border-border' : ''}`);
    item.append(el('dt', 'type-label text-foreground-tertiary', label), el('dd', 'type-body-strong num text-foreground break-words', value));
    if (note) item.append(el('dd', 'type-micro text-foreground-tertiary', note));
    row.append(item);
  });
  return row;
}

function stepButton(id) {
  const node = el('button', 'rounded-md border border-border bg-surface px-1.5 py-0.5 type-table text-foreground hover:bg-surface-hover');
  node.type = 'button';
  node.textContent = pageById(id).path;
  node.addEventListener('click', () => openInspector(id));
  return node;
}

function routeSection(page) {
  const route = routeFromHome(page.id);
  if (!route) {
    const all = ins(page.id, 'all');
    const reason = all.length === 0 ? 'No page links to it.' : all.every((link) => link.rel === 'nofollow') ? 'Every link to it is nofollow.' : 'The pages that link to it cannot be reached from the home page either.';
    return section('Route from home', muted(`Not reachable from the home page through followed links. ${reason}`));
  }
  if (route.length === 1) return section('Route from home', muted('This is the home page.'));
  const line = el('div', 'flex flex-wrap items-center gap-1');
  route.forEach((step, index) => {
    if (index > 0) line.append(icon('chevron-right', 'size-icon-xs text-foreground-tertiary'));
    line.append(index === route.length - 1 ? el('span', 'px-1.5 py-0.5 type-table text-foreground', pageById(step.id).path) : stepButton(step.id));
  });
  line.append(el('span', 'ml-1 type-meta num', plural(route.length - 1, 'click')));
  return section('Route from home', line);
}

function suggestionsSection(page) {
  const all = suggestedLinks(page.id, 100);
  const shown = all.slice(0, 5);
  const target = `${HOST_URL}${page.path}`;
  const sentence = (item) => `Add a link on ${HOST_URL}${pageById(item.id).path} to ${target} with the anchor "${item.anchor}"`;
  if (shown.length === 0) {
    const live = page.status === 200 && page.indexable;
    const none = !live ? 'Suggestions need a live, indexable page.' : hasRelatedPages(page.id) ? 'No suggestion: every related page already links here.' : 'No related pages found yet.';
    return section('Suggested links', muted(none));
  }
  const list = el('ul', 'flex flex-col');
  shown.forEach((item) => {
    const row = el('li', 'flex items-start gap-2 py-1.5 border-b border-border-subtle');
    const text = el('div', 'min-w-0 flex-1 flex flex-col items-start');
    const open = el('button', 'max-w-full truncate type-label text-foreground text-left hover:text-primary-text');
    open.type = 'button';
    open.textContent = pageById(item.id).path;
    open.addEventListener('click', () => openInspector(item.id));
    text.append(open, el('span', 'type-meta', item.reasons.join('. ')), el('span', 'type-meta text-foreground', `Anchor: "${item.anchor}"`));
    const copy = el('button', BUTTON_SM, 'Copy');
    copy.type = 'button';
    copy.setAttribute('aria-label', `Copy suggestion for ${pageById(item.id).path}`);
    copy.addEventListener('click', () => copyText(sentence(item), 'Suggestion copied'));
    row.append(text, copy);
    list.append(row);
  });
  const exportButton = el('button', `${BUTTON_SM} self-start`);
  exportButton.type = 'button';
  exportButton.append(icon('download', 'size-icon-sm text-foreground-tertiary'), el('span', '', 'Export suggestions'));
  exportButton.addEventListener('click', () => downloadCsv(`internal-links-suggestions-${page.id}.csv`, [
    ['Source page', 'Target page', 'Anchor', 'Reasons'],
    ...all.map((item) => [`${HOST_URL}${pageById(item.id).path}`, target, item.anchor, item.reasons.join('; ')]),
  ]));
  return section('Suggested links', list, exportButton, el('p', 'type-meta text-foreground-tertiary', 'Suggestions match subjects and tags. Reading page text arrives with link opportunities.'));
}

function barList(rows, total) {
  const list = el('ul', 'flex flex-col gap-1');
  rows.forEach(([label, count, color, key]) => {
    const row = el('li', 'flex items-center gap-2 type-body');
    const track = el('span', 'h-2 flex-1 overflow-hidden rounded-2xs bg-surface-subtle');
    const fill = el('span', `block h-full ${color}`);
    fill.style.width = total > 0 ? `${(count / total) * 100}%` : '0';
    track.append(fill);
    row.append(el('span', 'w-24 shrink-0 truncate text-foreground-secondary', label), track, el('span', 'w-6 text-right num', String(count)));
    if (key) row.dataset.key = key;
    list.append(row);
  });
  return list;
}

/** A change against the previous crawl as text with a tone. `lowerIsBetter` turns the tone for click depth. */
function change(value, unit, lowerIsBetter = false, isNew = false) {
  if (isNew) return el('span', 'inline-flex h-badge items-center rounded-sm px-1.5 type-label whitespace-nowrap bg-surface-subtle text-foreground-secondary', 'New');
  if (value === 'lost') return el('span', 'type-meta text-negative-text', 'No longer reachable');
  if (value === 'found') return el('span', 'type-meta text-positive-text', 'Now reachable');
  if (value === null) return el('span', 'type-meta text-foreground-tertiary', 'Not known');
  if (value === 0) return el('span', 'type-meta text-foreground-tertiary', 'No change');
  const good = lowerIsBetter ? value < 0 : value > 0;
  return el('span', `type-meta num ${good ? 'text-positive-text' : 'text-negative-text'}`, `${value > 0 ? '+' : '-'}${Math.abs(value)} ${unit}`);
}

function changesSection(page) {
  const title = 'Changes since the last crawl';
  if (crawlOrder(state.crawl) <= 1) return section(title, muted('This is the oldest crawl, so there is nothing to compare it with.'));
  const delta = pageDelta(page.id);
  const isNew = page.since === crawlOrder(state.crawl);
  const lines = [
    ['Editorial links in', String(ins(page.id, 'editorial').length), change(delta.editorialIn, 'links', false, isNew)],
    ['Click depth', depth[page.id] === undefined ? 'Not reachable' : String(depth[page.id]), change(delta.depth, 'clicks', true, isNew)],
  ];
  const list = el('ul', 'flex flex-col');
  lines.forEach(([label, value, node]) => {
    const row = el('li', 'flex items-center gap-2 py-1 border-b border-border-subtle type-body');
    row.append(el('span', 'min-w-0 flex-1 truncate text-foreground-secondary', label), el('span', 'num text-foreground', value), node);
    list.append(row);
  });
  return section(title, list);
}

function keywordsSection(page) {
  const rows = keywordsOf(page.id);
  if (rows.length === 0) return section('Tracked keywords', muted('No tracked keywords for this page. Add keywords in Keywords to see ranks here.'));
  const average = avgRank(page.id);
  const table = el('table', 'w-full border-collapse');
  table.setAttribute('aria-label', 'Tracked keywords');
  const head = el('tr');
  [['Keyword', 'text-left'], ['Rank', 'text-right'], ['Volume', 'text-right']].forEach(([label, align]) => {
    const th = el('th', `border-b border-border py-1 pr-2 last:pr-0 type-table-header text-foreground-tertiary font-normal ${align}`, label);
    th.scope = 'col';
    head.append(th);
  });
  const thead = el('thead');
  thead.append(head);
  const body = el('tbody');
  rows.forEach((row) => {
    const tr = el('tr');
    const name = el('th', 'border-b border-border-subtle py-1.5 pr-2 type-table text-foreground text-left font-normal', row.keyword);
    name.scope = 'row';
    const rank = el('td', 'border-b border-border-subtle py-1.5 pr-2 text-right');
    if (row.rank === null) rank.append(el('span', 'type-table text-foreground-tertiary', 'Not in top 100'));
    else {
      rank.append(el('span', 'type-table num text-foreground', `#${row.rank}`));
      if (row.change !== 0) rank.append(el('span', `ml-1.5 type-label ${row.change > 0 ? 'text-positive-text' : 'text-negative-text'}`, `${row.change > 0 ? 'up' : 'down'} ${Math.abs(row.change)}`));
    }
    body.append(tr);
    tr.append(name, rank, el('td', 'border-b border-border-subtle py-1.5 type-table num text-foreground text-right', number(row.volume)));
  });
  table.append(thead, body);
  return section('Tracked keywords', table,
    el('p', 'type-meta num', average === null ? 'No keyword ranks yet.' : `Average rank ${average.toFixed(1)}`),
    el('p', 'type-meta text-foreground-tertiary', 'From checknext rank tracking'));
}

function citationsSection(page) {
  const counts = citationsOf(page.id);
  if (counts.total === 0) return section('AI citations', muted('No AI answers cited this page yet.'));
  const grid = el('dl', 'grid grid-cols-3 rounded-md border border-border');
  [['ChatGPT', counts.chatgpt], ['Gemini', counts.gemini], ['Google AI Mode', counts.aimode]].forEach(([label, value], index) => {
    const item = el('div', `flex flex-col px-2 py-2 ${index < 2 ? 'border-r border-border' : ''}`);
    item.append(el('dt', 'type-label text-foreground-tertiary', label), el('dd', 'type-body-strong num text-foreground', number(value)));
    grid.append(item);
  });
  return section('AI citations', grid, el('p', 'type-meta text-foreground-tertiary', 'Answers that cited this page in the last 28 days'));
}

function linkingSection(page) {
  const editorial = ins(page.id, 'editorial');
  const byTier = tierKeys().map((key) => [tierCode(key), editorial.filter((link) => tierIdOf(pageById(link.from)) === key).length, tierBg(key)]);
  const byPlacement = PLACEMENT_ORDER.map((key) => [PLACEMENT_LABEL[key], new Set(links.filter((link) => isActiveLink(link) && link.to === page.id && link.from !== page.id && link.placement === key).map((link) => link.from)).size, 'bg-primary']);
  const maxPlacement = Math.max(1, ...byPlacement.map(([, count]) => count));
  return section('Linking pages by tier',
    editorial.length === 0 ? muted('No editorial links point here.') : barList(byTier, Math.max(1, ...byTier.map(([, count]) => count))),
    el('h3', 'type-label text-foreground-tertiary pt-2', 'Linking pages by placement'),
    barList(byPlacement, maxPlacement));
}

function anchorsSection(page) {
  const stats = anchorStats(page.id, 'editorial', 5);
  if (stats.total === 0) return section('Anchor text pointing here', muted('No editorial links point here, so there are no anchors.'));
  const list = el('ul', 'flex flex-col');
  stats.top.forEach((anchor) => {
    const row = el('li', 'flex items-center gap-2 py-1 border-b border-border-subtle type-body');
    row.append(el('span', 'min-w-0 flex-1 truncate', `"${anchor.text}"`));
    if (anchor.generic) row.append(el('span', `inline-flex h-badge items-center rounded-sm px-1.5 type-label whitespace-nowrap ${WARNING}`, 'Generic'));
    row.append(el('span', 'num text-foreground-secondary', String(anchor.count)));
    list.append(row);
  });
  const share = Math.round(stats.genericShare * 100);
  const children = [list, el('p', 'type-meta num', `${plural(stats.distinct, 'distinct anchor')}, ${share}% generic`)];
  if (stats.matchesKeyword === false) children.push(el('p', 'type-meta text-warning-text', "None of the anchors contain this page's tracked keywords."));
  if (stats.matchesKeyword === true) children.push(el('p', 'type-meta text-positive-text', 'An anchor matches a tracked keyword.'));
  return section('Anchor text pointing here', ...children);
}

function viewAll(page) {
  const button = el('button', 'self-start type-table text-link hover:underline', 'View all in Links');
  button.type = 'button';
  button.addEventListener('click', () => {
    Object.assign(state.links, { search: page.path, placement: '', pair: null, limit: 200 });
    closeInspector();
    globalThis.location.hash = '#/internal-links/links';
  });
  return button;
}

function pageList(title, items, idOf, page) {
  const list = el('ul', 'flex flex-col');
  items.slice(0, LIST_LIMIT).forEach((link) => {
    const other = pageById(idOf(link));
    const row = el('li', 'border-b border-border-subtle');
    const open = el('button', 'w-full flex flex-col py-1.5 text-left hover:text-primary-text');
    open.type = 'button';
    open.append(el('span', 'truncate type-label text-foreground', other.path), el('span', 'truncate type-label text-foreground-tertiary', `"${link.anchor}", ${PLACEMENT_LABEL[link.placement].toLowerCase()}`));
    open.addEventListener('click', () => openInspector(other.id));
    row.append(open);
    list.append(row);
  });
  const more = items.length > LIST_LIMIT ? el('p', 'type-meta', `Showing ${LIST_LIMIT} of ${items.length}.`) : null;
  return section(`${title} (${items.length})`, items.length === 0 ? muted('None in editorial links.') : list, ...(more ? [more] : []), ...(items.length > 0 ? [viewAll(page)] : []));
}

// -------------------------------------------------------------------------------------------------
// The tabs

const SEVERITY_LABEL = { error: 'Error', warning: 'Warning', notice: 'Notice' };
const SEVERITY_TONE = { error: 'negative', warning: 'warning', notice: 'neutral' };

const indexability = (page) => {
  if (page.status === 200) return page.indexable ? 'Yes' : `No, ${{ canonical: 'canonical elsewhere', noindex: 'noindex', blocked: 'blocked by robots.txt' }[page.reason] ?? (page.reason || 'not indexable')}`;
  return page.status >= 300 && page.status < 400 ? 'No, redirects' : 'No, error page';
};

const perfPageOf = (page) => listPages().find((entry) => entry.path === page.path) ?? null;

/** Opens one check on the Issues page: the address carries the check, and the page reads it when its route opens. */
export function goToCheck(id, tab) {
  const target = `#/issues${tab === 'on-page' ? '/on-page' : ''}`;
  const same = globalThis.location.hash === target;
  globalThis.location.hash = target;
  globalThis.history.replaceState(null, '', `${globalThis.location.pathname}?issue=${id}${target}`);
  // When that route is already open no route change happens, so the page is told to read the address again
  if (same) globalThis.dispatchEvent(new globalThis.CustomEvent('preview-route', { detail: globalThis.PreviewUI.currentRoute() }));
}

/** Switches the drawer to another tab of the same page. */
function showTab(key) {
  activeTab = key;
  draw();
}


/** A number of the page with its label and a note, which opens the tab that explains it. */
function tile({ label, value, note, tab, plain = false }) {
  const node = el('button', 'flex min-w-0 flex-col items-start gap-0.5 bg-surface p-3 text-left hover:bg-surface-subtle focus-visible:focus-ring-inset');
  node.type = 'button';
  node.setAttribute('aria-label', `${label}: ${value}${note ? `, ${note}` : ''}. Opens the ${TABS.find(([key]) => key === tab)[1]} tab.`);
  node.append(el('span', 'type-label text-foreground-tertiary', label), el('span', `num wrap-anywhere ${plain || value === 'Not known' ? 'type-body' : 'type-metric-sm'}`, value));
  if (note) node.append(el('span', 'type-meta text-foreground-secondary', note));
  node.addEventListener('click', () => showTab(tab));
  return node;
}

/** The Search Console numbers of the page: Monitoring's month when the page is tracked, the crawl's last 28 days when not. */
function searchNumbers(page) {
  const state = readState('');
  const period = rangesOf(state).current.label;
  if (page.status !== 200) return { period, clicks: 'Not known', impressions: 'Not known', trend: null };
  const model = pageModel(searchPageOf(page.path).id, state);
  const format = (value) => (value === null || value === undefined ? 'Not known' : number(Math.round(value)));
  return { period, clicks: format(model.tiles.clicks?.cur), impressions: format(model.tiles.impressions?.cur), trend: model.tiles.clicks?.change?.text ?? null };
}

function overviewTab(page) {
  const found = issuesOf(page.id);
  const search = searchNumbers(page);
  const citations = citationsOf(page.id).total;
  const editorialIn = ins(page.id, 'editorial').length;
  const reach = depth[page.id];

  // What the page is, in badges (the app's Chips): status, indexable, sitemap and tier
  const BADGE = { positive: 'border-transparent bg-positive-subtle text-positive-text', warning: 'border-transparent bg-warning-subtle text-warning-text', neutral: 'border-neutral-border bg-neutral-subtle text-neutral-text' };
  const badge = (label, tone) => el('span', `inline-flex shrink-0 items-center gap-1 type-micro whitespace-nowrap h-badge rounded-sm border px-2 ${BADGE[tone]}`, label);
  const chips = el('div', 'flex flex-wrap items-center gap-1.5');
  chips.append(page.status === 200 ? badge('200', 'positive') : statusBadge(page), page.indexable ? badge('Indexable', 'positive') : badge(indexability(page), 'warning'), badge(page.inSitemap ? 'In the sitemap' : 'Not in the sitemap', 'neutral'), tierBadge(tierIdOf(page), { withName: true }));

  // Eight numbers, joined by hairlines, each opening the tab behind it (the app's Tiles)
  const ranks = keywordsOf(page.id).map((row) => row.rank).filter((rank) => Number.isFinite(rank));
  const numbers = el('div', 'grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border @xl:grid-cols-4');
  numbers.append(
    tile({ label: 'Clicks', value: search.clicks, note: 'last 28 days', tab: 'search' }),
    tile({ label: 'Impressions', value: search.impressions, note: 'last 28 days', tab: 'search' }),
    tile({ label: 'Tracked keywords', value: number(keywordsOf(page.id).length), note: ranks.length === 0 ? 'none rank yet' : `best rank ${Math.min(...ranks)}`, tab: 'search' }),
    tile({ label: 'AI citations', value: number(citations), note: 'last 28 days', tab: 'ai' }),
    tile({ label: 'Links in', value: number(editorialIn), note: `editorial, ${number(ins(page.id, 'all').length)} in all`, tab: 'links' }),
    tile({ label: 'Links out', value: number(outs(page.id, 'editorial').length), note: `editorial, ${number(outs(page.id, 'all').length)} in all`, tab: 'links' }),
    tile({ label: 'Depth', value: reach === undefined ? 'Not reachable by links' : String(reach), note: reach === undefined ? null : 'clicks from the home page', tab: 'links', plain: reach === undefined }),
    tile({ label: 'Issues', value: found.total === 0 ? 'None found' : number(found.total), note: found.error > 0 ? plural(found.error, 'error') : found.warning > 0 ? plural(found.warning, 'warning') : found.notice > 0 ? plural(found.notice, 'notice') : null, tab: 'issues', plain: found.total === 0 }),
  );
  const tiles = el('div', '@container');
  tiles.setAttribute('role', 'group');
  tiles.setAttribute('aria-label', 'Page numbers');
  tiles.append(numbers);

  // Needs attention: up to five issues with the fix under each; the rest is on the Issues tab
  const MOST = 5;
  let more = null;
  if (found.total > MOST) {
    more = el('button', 'inline-flex h-control-sm items-center rounded-md px-2 type-body-strong text-link hover:underline', `See all ${plural(found.total, 'issue')}`);
    more.type = 'button';
    more.addEventListener('click', () => showTab('issues'));
  }
  const attention = [];
  if (found.total === 0) attention.push(el('p', 'type-body text-foreground-tertiary', 'No issues found on this page'));
  else {
    const list = el('ul', 'flex flex-col gap-2');
    found.items.slice(0, MOST).forEach((item) => {
      const check = CHECKS.find((candidate) => candidate.id === item.id);
      const row = el('li', 'flex flex-col items-start gap-1');
      row.append(flagBadge({ label: SEVERITY_LABEL[item.severity], tone: SEVERITY_TONE[item.severity] }), el('span', 'type-body wrap-anywhere', item.name));
      if (check) row.append(el('span', 'type-meta wrap-anywhere text-foreground-secondary', check.fix));
      list.append(row);
    });
    attention.push(list);
  }

  // About: the crawl's facts about the page, as the app's KeyValues
  const crawl = currentCrawl();
  const facts = [['Title', page.title ?? 'No title'], ['Address', null], ['Canonical', page.canonical ?? 'None set']];
  if (page.redirect) facts.push(['Redirects to', pageById(page.redirect)?.path ?? 'another page']);
  facts.push(['Last crawled', dateText(crawlDate(crawl))]);
  const list = el('dl', 'grid grid-cols-5 gap-x-4 gap-y-2');
  facts.forEach(([label, value]) => {
    const row = el('div', 'col-span-5 grid grid-cols-subgrid');
    const dd = el('dd', 'col-span-3 min-w-0 type-body wrap-anywhere text-foreground');
    if (label === 'Address') {
      const address = el('span', 'flex items-start gap-1');
      address.append(el('span', 'min-w-0 flex-1 wrap-anywhere', `${HOST_URL}${page.path}`), iconButton('copy', 'Copy address', () => {
        copyText(`${HOST_URL}${page.path}`);
        toast({ title: 'Address copied', tone: 'success' });
      }, 'size-control-xs'));
      dd.append(address);
    } else dd.append(value);
    row.append(el('dt', 'col-span-2 min-w-0 type-label wrap-anywhere text-foreground-tertiary', label), dd);
    list.append(row);
  });

  // When the page was last edited, with the way into the History tab
  const history = historyOf(page, { end: crawlDate(crawl), tracked: perfPageOf(page) !== null });
  const edited = el('div', 'flex flex-wrap items-center gap-x-2 gap-y-1');
  if (history.readable) {
    edited.append(el('span', 'type-body text-foreground-secondary', history.declared ? `Last edited ${dateText(history.declared.date)}.` : history.lastChange ? `Last change seen ${dateText(history.lastChange)}.` : `No change seen since ${dateText(history.historyStarts)}.`));
    const link = el('button', 'type-table text-link hover:underline', 'See history');
    link.type = 'button';
    link.addEventListener('click', () => showTab('history'));
    edited.append(link);
  }
  return [chips, edited, tiles, sectionWith({ title: 'Needs attention', action: more }, ...attention), section('About', list), tierSection(page)];
}

function issuesTab(page) {
  const found = issuesOf(page.id);
  if (found.total === 0) return [muted('No issues found on this page. The crawl ran every check that its stored data allows.')];
  const list = el('ul', 'flex flex-col');
  found.items.forEach((item) => {
    const check = CHECKS.find((candidate) => candidate.id === item.id);
    const row = el('li', 'flex flex-col items-start gap-1 border-b border-border-subtle py-3 first:pt-0');
    const head = el('div', 'flex w-full items-center gap-2');
    head.append(flagBadge({ label: SEVERITY_LABEL[item.severity], tone: SEVERITY_TONE[item.severity] }), el('span', 'min-w-0 flex-1 type-body-strong text-foreground', item.name));
    row.append(head);
    if (item.detail) row.append(el('span', 'type-body text-foreground-secondary', item.detail));
    if (check) row.append(el('span', 'type-body text-foreground-secondary', `Fix: ${check.fix}`));
    const open = el('button', 'type-table text-link hover:underline', 'See all pages with this issue');
    open.type = 'button';
    open.addEventListener('click', () => {
      closeInspector();
      goToCheck(item.id, item.tab);
    });
    row.append(open);
    list.append(row);
  });
  const own = flags(page).filter((flag) => ['deepAuto', 'fewLinks', 'genericAnchors'].includes(flag.key));
  const blocks = [list];
  if (own.length > 0) {
    const wrap = el('ul', 'flex flex-col gap-3');
    own.forEach((flag) => {
      const row = el('li', 'flex flex-col items-start gap-1');
      row.append(flagBadge(flag), el('span', 'type-body text-foreground-secondary', FLAG_TEXT[flag.key] ?? ''));
      wrap.append(row);
    });
    blocks.push(section('Link observations', wrap));
  }
  return blocks;
}

/**
 * Search: the Search Console detail of the page, for every live page, tracked or not. Monitoring is only the list of the
 * special pages you follow month by month; the detail of a page is open to all of them. It is the same component as
 * Monitoring's, without a header of its own (the drawer has one). Its period and filters are kept while you stay on the page.
 */
function searchTab(page) {
  const blocks = [keywordsSection(page)];
  if (page.status !== 200) {
    disposeEmbedded();
    blocks.push(section('Search Console', muted('Only a page that returns 200 has search data. This address answers with ' + page.status + '.')));
    return blocks;
  }
  const searched = searchPageOf(page.path);
  if (searchFor !== searched.id) {
    searchState = { ...readState(''), page: searched.id };
    searchFor = searched.id;
  }
  disposeEmbedded();
  // `detail` exists only once createDetail returns; its first update can already ask for a change of state
  let detail = null;
  detail = createDetail({
    get: () => searchState,
    set: (patch) => {
      searchState = { ...searchState, ...patch };
      detail?.update();
    },
    shell: 'embedded',
    pageId: searched.id,
    onClose: () => {},
    onStep: () => {},
    canStep: () => false,
  });
  embedded = detail;
  blocks.push(section('Search Console', detail.root));
  return blocks;
}

function linksTab(page) {
  const journey = el('button', `${BUTTON_SM} self-start`);
  journey.type = 'button';
  journey.append(icon('workflow', 'size-icon-sm text-foreground-tertiary'), el('span', '', 'Open in journey'));
  journey.addEventListener('click', () => {
    setFocus(page.id);
    closeInspector();
  });
  return [
    metricStrip(page),
    journey,
    routeSection(page),
    linkingSection(page),
    anchorsSection(page),
    pageList('Linking pages', ins(page.id, 'editorial'), (link) => link.from, page),
    pageList('Outlinks', outs(page.id, 'editorial'), (link) => link.to, page),
    suggestionsSection(page),
    changesSection(page),
  ];
}

const TAB_BODY = {
  overview: overviewTab,
  issues: issuesTab,
  search: searchTab,
  outline: (page) => outlineTab(page, { goToCheck: (id, tab) => { closeInspector(); goToCheck(id, tab); }, redraw: () => { restoreKey = 'headings-toggle'; draw(); }, muted, pageById }),
  links: linksTab,
  history: (page) => historyTab(page, { crawl: currentCrawl(), tracked: perfPageOf(page) !== null, muted }),
  notes: (page) => notesTab(page, { redraw: (key) => { restoreKey = key; draw(); }, openPage: (id) => openInspector(id), goToCheck: (id, tab) => { closeInspector(); goToCheck(id, tab); } }),
  ai: (page) => [citationsSection(page)],
};

/** A ghost icon button, as the inspector header draws its close and step buttons. */
function ghost(name, label, onClick) {
  const node = el('button', `${GHOST} ${ICON_SM}`);
  node.type = 'button';
  node.setAttribute('aria-label', label);
  node.dataset.tip = label;
  node.append(icon(name, 'size-icon-sm'));
  node.addEventListener('click', onClick);
  return node;
}

function tabStrip(page) {
  const strip = el('div', `${APP_TAB_BAR} mt-1 px-4`);
  strip.setAttribute('role', 'tablist');
  strip.setAttribute('aria-label', 'Page sections');
  TABS.forEach(([key, label]) => {
    const on = key === activeTab;
    const tab = el('button', appTabClass(on));
    tab.type = 'button';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(on));
    // The label over an unseen bold copy, so a tab is as wide chosen or not (ReservedLabel in components/ui/tabs.tsx)
    const reserved = el('span', 'grid');
    reserved.append(el('span', 'col-start-1 row-start-1', label), el('span', 'invisible col-start-1 row-start-1 type-body-strong', label));
    reserved.lastChild.setAttribute('aria-hidden', 'true');
    tab.append(reserved);
    const notes = key === 'notes' ? noteCount(page) : 0;
    if (notes > 0) tab.append(' ', el('span', 'num type-micro text-foreground-tertiary', String(notes)));
    tab.addEventListener('click', () => showTab(key));
    strip.append(tab);
  });
  return strip;
}

function step(delta) {
  const ids = (stepOrder ?? shownPageIds)();
  const index = ids.indexOf(state.open);
  if (index === -1) return;
  const next = ids[index + delta];
  if (next) openInspector(next);
}

function draw() {
  const scroll = host?.querySelector('[data-body]')?.scrollTop ?? 0;
  const same = host?.dataset.page === state.open;
  host?.remove();
  host = null;
  const page = state.open ? pageById(state.open) : null;
  if (!page) return;
  host = el('aside', 'flex flex-col rounded-xl border border-border bg-background shadow-inspector fixed top-inspector-top right-3 bottom-3 z-(--z-drawer)');
  host.dataset.page = page.id;
  // Resizable like every drawer: a handle on the left edge, one saved width, 640 px until the person picks one
  globalThis.PreviewUI.attachResizableWidth(host).apply(640);
  host.setAttribute('aria-label', `Page ${page.path}`);
  const ids = (stepOrder ?? shownPageIds)();
  const index = ids.indexOf(page.id);
  const frame = el('div', 'flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl');
  // The header of components/app/inspector/inspector.tsx: the path, then "Page", the title and the step buttons
  const head = el('div', 'flex flex-col gap-2 px-4 pt-4');
  const titleRow = el('div', 'flex items-start gap-2');
  const tools = el('div', 'flex shrink-0 items-center gap-1');
  tools.append(ghost('x', 'Close', closeInspector));
  titleRow.append(el('h2', 'line-clamp-2 min-w-0 flex-1 type-inspector-title text-balance text-foreground outline-none', page.path), tools);
  const metaRow = el('div', 'flex min-h-control-sm items-center gap-2');
  const meta = el('p', 'flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 type-meta');
  const aria = el('span', '', '·');
  aria.setAttribute('aria-hidden', 'true');
  meta.append(el('span', 'num', 'Page'), aria, el('span', 'type-meta text-foreground-secondary', page.title));
  const previous = ghost('chevron-up', 'Previous page', () => step(-1));
  const next = ghost('chevron-down', 'Next page', () => step(1));
  previous.disabled = index <= 0;
  next.disabled = index === -1 || index >= ids.length - 1;
  const nav = el('div', 'flex shrink-0 items-center gap-1');
  nav.append(previous, next);
  metaRow.append(meta);
  if (index !== -1) metaRow.append(nav);
  head.append(titleRow, metaRow);
  const content = el('div', 'min-h-0 flex-1 overflow-y-auto overscroll-contain');
  const panel = el('div', 'flex flex-col gap-3 p-4');
  content.dataset.body = '';
  panel.append(...TAB_BODY[activeTab](page));
  content.append(panel);
  // A tab other than Search holds no Monitoring detail: let it go
  if (activeTab !== 'search') disposeEmbedded();
  const bodyWrap = el('div', 'flex min-w-0 flex-col min-h-0 flex-1');
  bodyWrap.append(tabStrip(page), content);
  // The footer: Copy URL on the left, Visit page and Open in journey on the right
  const foot = el('div', 'flex shrink-0 items-center gap-2 border-t border-border-subtle bg-surface px-5 py-3');
  const copy = el('button', `${SECONDARY} h-control-sm px-2`);
  copy.type = 'button';
  copy.append(icon('copy', 'size-icon-sm shrink-0'), 'Copy URL');
  copy.addEventListener('click', () => copyText(`${HOST_URL}${page.path}`, 'URL copied'));
  const right = el('div', 'ml-auto flex items-center gap-2');
  const visit = el('a', `${SECONDARY} h-control px-3`);
  visit.href = `${HOST_URL}${page.path}`;
  visit.target = '_blank';
  visit.rel = 'noopener noreferrer';
  visit.append(icon('external-link', 'size-icon shrink-0'), 'Visit page');
  const journey = el('button', `${PRIMARY} h-control px-3`);
  journey.type = 'button';
  journey.append(icon('workflow', 'size-icon shrink-0'), 'Open in journey');
  journey.addEventListener('click', () => {
    setFocus(page.id);
    closeInspector();
  });
  right.append(visit, journey);
  foot.append(copy, right);
  frame.append(head, bodyWrap, foot);
  host.append(frame);
  host.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeInspector();
  });
  document.body.append(host);
  if (same) content.scrollTop = scroll;
  else host.querySelector('button')?.focus();
  // The control that was used was rebuilt: focus goes back to it, or to the tab in use, so Escape keeps closing the drawer
  if (same && restoreKey) host.querySelector(`[data-restore="${restoreKey}"]`)?.focus({ preventScroll: true });
  else if (same) host.querySelector('[role=tab][aria-selected=true]')?.focus({ preventScroll: true });
  restoreKey = null;
}

window.addEventListener('preview-leave', closeInspector);
