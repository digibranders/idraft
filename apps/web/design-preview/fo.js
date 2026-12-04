/* global document, window, location, history, URLSearchParams */
/**
 * The Fan-out queries page of the static preview (route #/fanout, tabs #/fanout/queries, /prompts, /pages): the searches
 * a platform runs to build an answer, what they bring back, and where your site stands in them.
 *
 * Layout: one row with the page tabs on the left and the scope (Platform) and Export on the right, the MetricStrip with
 * six measures, then the tab. Overview is a grid of cards; Fan-out queries and Prompts are tables that open the right
 * inspector (440 px); Pages lists what the searches retrieved. The period and the location stay in the top bar.
 *
 * The project is Eventus Security. The fan-out queries and the pages, your own among them, are real: fo-raw.js holds
 * one answer per prompt and platform, read through DataForSEO (ChatGPT from its app, Gemini through the Gemini API,
 * whose app does not show the searches). The eight weekly runs and the Google figures are sample data built on that
 * capture in fo-data.js, and the page says so. Every control writes the address.
 */
import { formatDecimal, formatInteger, formatPercent } from './vendor/format/number.js';
import { CAPTURE, HISTOGRAM_BINS, NOT_SHOWN, OWN_DOMAIN, PERIOD_START, PLATFORMS, PROMPT_BY_ID, WEEKS, addedWords, brandRows, histogramOf, hostOf, intents, pageRows, pathOf, platformOf, promptRows, promptRuns, queryDetail, queryRows, summaryOf, typeLabel } from './fo-data.js';
import { chartHost, disposeCharts, mountChart } from './aiov-charts.js';
import { createSelect } from './aiov-controls.js';
import { NEUTRAL_BADGE, barList, cardFrame, el, emptyBody, icon, infoButton, sampleBadge, sparkline } from './aiov-parts.js';
import { richLineOption } from './aiov-rich.js';
import { BUTTON, SMALL_BUTTON, buildTable, engineMark, kv, miniTable, rankList, sorted } from './fp.js';

const ui = window.PreviewUI;
const view = ui.$('[data-view="fanout"]');
const inspector = ui.$('#inspector');
const panelOf = (name) => ui.$(`[data-panel="${name}"]`, inspector);

// -------------------------------------------------------------------------------------------------
// State, kept in the address

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'queries', label: 'Fan-out queries' },
  { id: 'prompts', label: 'Prompts' },
  { id: 'pages', label: 'Pages' },
];
/** What the Fan-out queries table lists. Each choice is a question a person comes here with. */
const SHOWS = [
  { id: 'all', label: 'All fan-out queries', test: () => true },
  { id: 'new', label: 'New this period', test: (row) => row.isNew },
  { id: 'missing', label: 'Your site not retrieved', test: (row) => row.own === 'none' },
  { id: 'uncited', label: 'Retrieved, not cited', test: (row) => row.own === 'retrieved' },
  { id: 'untracked', label: 'Not tracked as a keyword', test: (row) => !row.google.tracked },
  { id: 'low', label: 'You rank below the top 10', test: (row) => row.google.rank === null || row.google.rank > 10 },
];
/** The table shows one set of columns at a time, so it holds every measure without scrolling sideways. */
const COLUMN_SETS = [
  { id: 'summary', label: 'Summary' },
  { id: 'wording', label: 'Wording' },
  { id: 'retrieval', label: 'Retrieval' },
  { id: 'google', label: 'Google' },
];
const LEVELS = [
  { id: 'domain', label: 'Domains' },
  { id: 'page', label: 'Pages' },
];
const OWNERS = [
  { id: 'all', label: 'All domain types', test: () => true },
  { id: 'own', label: 'Your site', test: (row) => row.type === 'own' },
  { id: 'competitor', label: 'Competitors', test: (row) => row.type === 'competitor' },
  { id: 'uncited', label: 'Retrieved, never cited', test: (row) => row.cited === 0 },
];
const PAGE_SIZE = 100;
const DEFAULTS = { platform: 'all', show: 'all', columns: 'summary', level: 'domain', owner: 'all', search: '' };
const state = {
  ...DEFAULTS,
  tab: 'overview',
  limit: PAGE_SIZE,
  querySort: { key: 'answers', dir: 'desc' },
  promptSort: { key: 'distinct', dir: 'desc' },
  pageSort: { key: 'retrieved', dir: 'desc' },
};

/** The rows the open drawer steps through with its arrows: the list the person opened it from. */
let queryOrder = [];
let promptOrder = [];

const PLATFORM_OPTIONS = [{ id: 'all', label: 'All platforms' }, ...PLATFORMS.map((platform) => ({ id: platform.id, label: platform.label, logo: platform.logo, note: platform.api ? 'API' : undefined }))];
const among = (list, value, fallback) => (list.some((entry) => entry.id === value) ? value : fallback);

function readUrl() {
  const params = new URLSearchParams(location.search);
  state.platform = among(PLATFORM_OPTIONS, params.get('platform'), DEFAULTS.platform);
  state.show = among(SHOWS, params.get('show'), DEFAULTS.show);
  state.columns = among(COLUMN_SETS, params.get('columns'), DEFAULTS.columns);
  state.level = among(LEVELS, params.get('level'), DEFAULTS.level);
  state.owner = among(OWNERS, params.get('type'), DEFAULTS.owner);
  state.search = (params.get('q') ?? '').slice(0, 200);
}

function writeUrl() {
  const params = new URLSearchParams();
  const put = (name, key) => state[key] !== DEFAULTS[key] && params.set(name, String(state[key]));
  put('platform', 'platform');
  put('show', 'show');
  put('columns', 'columns');
  put('level', 'level');
  put('type', 'owner');
  if (state.search.trim() !== '') params.set('q', state.search.trim());
  // The open drawer keeps its place in the address
  const inspect = new URLSearchParams(location.search).get('inspect');
  if (inspect) params.set('inspect', inspect);
  const query = params.toString();
  history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`);
}

function set(patch) {
  Object.assign(state, { limit: PAGE_SIZE }, patch);
  writeUrl();
  render();
}

// -------------------------------------------------------------------------------------------------
// Small pieces

const pct0 = (ratio) => formatPercent(ratio, { decimals: 0 });
const count = (value, one, many) => `${formatInteger(value)} ${value === 1 ? one : many}`;
const queriesText = (value) => count(value, 'fan-out query', 'fan-out queries');
const answersText = (value) => count(value, 'answer', 'answers');
const scopeName = () => (state.platform === 'all' ? 'ChatGPT and Gemini' : platformOf(state.platform).label);
/** A platform read through its API lists only the pages it cites, so retrieved and cited are one figure there. */
const citedOnly = () => PLATFORMS.some((platform) => platform.id === state.platform && platform.api);
const NEW_BADGE = 'h-badge inline-flex shrink-0 items-center px-2 rounded-sm border border-primary-border bg-primary-subtle text-primary-text type-micro';
const COUNT_BADGE = 'h-badge inline-flex shrink-0 items-center px-2 rounded-sm type-micro num border border-border text-foreground-secondary';
const API_TIP = 'Read through the Gemini API. The Gemini app does not show the searches it runs, so the app may search differently.';

const dot = (token, hollow = false) => {
  const mark = el('span', `size-2 shrink-0 rounded-full${hollow ? ' border' : ''}`);
  mark.style[hollow ? 'borderColor' : 'background'] = `var(--${token})`;
  mark.setAttribute('aria-hidden', 'true');
  return mark;
};

/** The marks of the platforms a row comes from, with the API note where it applies. */
function platformMarks(ids) {
  const wrap = el('span', 'inline-flex shrink-0 items-center gap-1.5');
  ids.forEach((id) => {
    const platform = platformOf(id);
    const mark = engineMark(platform.logo);
    mark.alt = platform.label;
    wrap.append(mark);
  });
  wrap.dataset.tip = ids.map((id) => (platformOf(id).api ? `${platformOf(id).label} (API)` : platformOf(id).label)).join(', ');
  return wrap;
}

const TYPE_TOKEN = { own: 'chart-1', competitor: 'chart-2', review: 'chart-3', publisher: 'chart-4', community: 'chart-5', other: 'chart-other' };
function typeCell(type) {
  const wrap = el('span', 'inline-flex min-w-0 items-center gap-2');
  wrap.append(dot(TYPE_TOKEN[type]), el('span', `truncate ${type === 'own' ? 'type-body-strong text-primary-text' : 'text-foreground-secondary'}`, typeLabel(type)));
  return wrap;
}

/** Where your site stands in the answers that issued a fan-out query. */
const OWN_STATE = {
  cited: { label: 'Cited', token: 'chart-1', className: 'type-body-strong text-primary-text' },
  retrieved: { label: 'Retrieved, not cited', token: 'chart-1', hollow: true, className: 'text-foreground' },
  none: { label: 'Not retrieved', token: 'chart-other', hollow: true, className: 'text-foreground-tertiary' },
};
function ownCell(row) {
  const look = OWN_STATE[row.own];
  const wrap = el('span', 'inline-flex min-w-0 items-center gap-2');
  wrap.append(dot(look.token, look.hollow), el('span', `truncate ${look.className}`, look.label));
  // The count keeps a fan-out query cited once apart from one cited in most of its answers
  if (row.own === 'cited') wrap.append(el('span', 'num shrink-0 type-meta', `${formatInteger(row.ownCited)} of ${formatInteger(row.answers)}`));
  if (row.own === 'retrieved') wrap.append(el('span', 'num shrink-0 type-meta', formatInteger(row.ownRetrieved)));
  wrap.dataset.tip = `Of the ${answersText(row.answers)} that issued it, ${formatInteger(row.ownRetrieved)} retrieved a page of ${OWN_DOMAIN} and ${formatInteger(row.ownCited)} cited one.`;
  return wrap;
}

function rankCell(google) {
  if (google.rank === null) return el('span', 'text-foreground-tertiary', 'Beyond depth');
  return el('span', `num ${google.rank <= 10 ? 'type-body-strong text-foreground' : 'text-foreground-secondary'}`, formatInteger(google.rank));
}

/** A number with a bar that compares it with the largest in the column. */
function barCell(value, top, token = 'chart-1') {
  const wrap = el('span', 'flex items-center gap-2');
  const bar = el('span', 'bar-column shrink-0');
  bar.style.width = `${Math.max(14, Math.round((value / top) * 72))}px`;
  bar.style.setProperty('--bar-color', `var(--${token})`);
  bar.setAttribute('aria-hidden', 'true');
  wrap.append(el('span', 'num w-12 shrink-0 text-right text-foreground', formatInteger(value)), bar);
  return wrap;
}

function segmented(label, options, current, onPick) {
  const group = el('div', 'inline-flex max-w-full shrink-0 overflow-x-auto rounded-md border border-border bg-surface p-0.5');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  options.forEach((option) => {
    const pressed = current === option.id;
    const button = el('button', `h-6 px-2 shrink-0 rounded-sm flex items-center gap-1.5 whitespace-nowrap focus-visible:focus-ring ${pressed ? 'bg-primary-subtle text-primary-text type-body-strong' : 'type-body text-foreground-secondary hover:bg-surface-hover hover:text-foreground'}`, option.label);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(pressed));
    button.addEventListener('click', () => onPick(option.id));
    group.append(button);
  });
  return group;
}

const INFO = {
  searched: { what: 'The share of answers for which the platform searched the web.', how: 'Answers with at least one fan-out query, divided by all valid answers in the period. An answer that shows none counts as not searching, even when it cites pages: ChatGPT does not always show its fan-out queries.' },
  perAnswer: { what: 'How many searches an answer runs when it searches at all.', how: 'Fan-out queries issued, divided by the answers that issued at least one. Answers that did not search are left out.' },
  distinct: { what: 'How many different fan-out queries the answers issued.', how: 'Each wording counts once, after lower case and extra spaces are removed, however many answers issued it.' },
  fresh: { what: 'Fan-out queries no answer issued in the four weeks before this period.', how: 'First seen inside the period, and not once in the period before it.' },
  retrieved: { what: 'The share of searching answers that brought back a page of your site.', how: 'Answers whose searches retrieved at least one of your pages, divided by the answers that ran a search. The data does not say which fan-out query found the page. The Gemini API lists only the pages it cites, so for Gemini retrieved and cited are the same.' },
  cited: { what: 'The share of searching answers that went on to cite a page of your site.', how: 'Answers that cite one of your pages, divided by the answers that ran a search. Retrieved and not cited is the gap between this and the measure before it.' },
};

// -------------------------------------------------------------------------------------------------
// The one control row: the tabs on the left, the platform and Export on the right

const title = el('h1', 'sr-only', 'Fan-out queries');
const tabs = el('div', 'inline-flex max-w-full shrink-0 overflow-x-auto');
tabs.setAttribute('role', 'tablist');
tabs.setAttribute('aria-label', 'Fan-out views');
const tabLinks = Object.fromEntries(TABS.map((tab, index) => [tab.id, Object.assign(el('a', ''), { href: index === 0 ? '#/fanout' : `#/fanout/${tab.id}` })]));
// A search term belongs to the table it was typed in: changing tab by hand drops it
Object.values(tabLinks).forEach((link) =>
  link.addEventListener('click', () => {
    if (state.search === '') return;
    state.search = '';
    writeUrl();
  }),
);
tabs.append(...Object.values(tabLinks));

function renderTabs() {
  TABS.forEach((tab, index) => {
    const on = state.tab === tab.id;
    const link = tabLinks[tab.id];
    link.className = `inline-flex h-control shrink-0 items-center justify-center gap-1.5 border px-3 select-none focus-visible:relative focus-visible:focus-ring-inset ${index === 0 ? 'rounded-l-md' : '-ml-px'} ${index === TABS.length - 1 ? 'rounded-r-md' : ''} ${on ? 'relative border-primary-border bg-primary-subtle type-body-strong text-primary-text' : 'border-border bg-surface type-body text-foreground-secondary hover:bg-surface-hover hover:text-foreground'}`;
    link.setAttribute('role', 'tab');
    link.setAttribute('aria-selected', String(on));
    link.textContent = tab.label;
  });
}

const platformSelect = createSelect({ name: 'Platform', options: PLATFORM_OPTIONS, get: () => state.platform, set: (id) => set({ platform: id }), width: 'min-w-60', showName: false });
const about = infoButton('Fan-out queries', {
  what: 'A fan-out query is a search a platform runs while it writes an answer. One prompt often leads to several, worded differently from the prompt. The pages those searches bring back are the pages the answer can cite.',
  how: `ChatGPT is read from its app. Gemini is read through the Gemini API, because the Gemini app does not show its searches. ${NOT_SHOWN.map((platform) => platform.label).join(' and ')} do not show theirs, which is not the same as running none. The fan-out queries and the pages here are real: each prompt was asked once on ${CAPTURE.fetched}. The weekly runs and the Google figures are sample data.`,
});
const exportButton = el('button', BUTTON);
exportButton.type = 'button';
exportButton.dataset.previewNote = 'Exporting the fan-out queries';
exportButton.append(icon('download', 'size-icon-sm'), el('span', '', 'Export'));
const scope = el('div', 'flex min-w-0 flex-wrap items-center gap-2 md:ml-auto');
scope.setAttribute('role', 'group');
scope.setAttribute('aria-label', 'Scope and actions');
scope.append(platformSelect.trigger, about, exportButton);
const toolbar = el('section', 'flex flex-wrap items-center gap-x-4 gap-y-2');
toolbar.setAttribute('aria-label', 'Views and scope');
toolbar.append(title, tabs, scope);

// -------------------------------------------------------------------------------------------------
// MetricStrip: six measures, each with its denominator and its definition one hover away

const strip = el('dl', 'grid grid-cols-2 @xl:grid-cols-3 @5xl:grid-cols-6 gap-px overflow-hidden rounded-lg border border-border bg-border-subtle');
const stripGroup = el('div', '@container');
stripGroup.setAttribute('role', 'group');
stripGroup.setAttribute('aria-label', 'Fan-out measures');
stripGroup.append(strip);

function stripItem({ key, label, value, context }) {
  const item = el('div', 'flex h-metric-strip min-w-0 flex-col justify-center gap-1 bg-surface px-4');
  const dt = el('dt', 'truncate type-label text-foreground-secondary', label);
  const dd = el('dd', 'flex min-w-0 items-baseline gap-2 rounded-sm outline-none focus-visible:focus-ring-inset');
  dd.append(el('span', `num type-metric-sm ${value === 'n/a' ? 'text-foreground-tertiary' : 'text-foreground'}`, value));
  if (context) dd.append(el('span', 'num min-w-0 truncate type-meta', context));
  const hint = `${INFO[key].what} ${INFO[key].how}`;
  dd.tabIndex = 0;
  dd.setAttribute('aria-label', `${label}: ${value}${context ? `, ${context}` : ''}. ${hint}`);
  item.dataset.tip = hint;
  item.append(dt, dd);
  return item;
}

function renderStrip(data) {
  const none = data.searched === 0;
  strip.replaceChildren(
    stripItem({ key: 'searched', label: 'Answers that searched', value: data.answers === 0 ? 'n/a' : pct0(data.searched / data.answers), context: `${formatInteger(data.searched)} of ${formatInteger(data.answers)}` }),
    stripItem({ key: 'perAnswer', label: 'Fan-out queries per answer', value: none ? 'n/a' : formatDecimal(data.perAnswer, 1), context: none ? undefined : `up to ${formatInteger(data.most)}` }),
    stripItem({ key: 'distinct', label: 'Fan-out queries', value: formatInteger(data.distinct), context: 'different wordings' }),
    stripItem({ key: 'fresh', label: 'New this period', value: formatInteger(data.fresh), context: data.distinct === 0 ? undefined : `${pct0(data.fresh / data.distinct)} of them` }),
    stripItem({ key: 'retrieved', label: 'Your site retrieved', value: none ? 'n/a' : pct0(data.ownRetrieved / data.searched), context: none ? undefined : `${formatInteger(data.ownRetrieved)} answers` }),
    stripItem({ key: 'cited', label: 'Your site cited', value: none ? 'n/a' : pct0(data.ownCited / data.searched), context: none ? undefined : `${formatInteger(data.ownCited)} answers` }),
  );
}

const body = el('div', 'flex flex-col gap-3');
view.replaceChildren(toolbar, stripGroup, body);

// -------------------------------------------------------------------------------------------------
// A table panel: a bar with the filters, the table (scrolls inside), a footer with the count

function tablePanel({ barLeft = [], searchLabel, table, footer, footerRight, empty, more }) {
  const panel = el('section', 'flex min-h-96 flex-col overflow-hidden rounded-lg border border-border bg-surface');
  const bar = el('div', 'flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-subtle px-3 py-2');
  const searchWrap = el('div', 'flex h-control-sm w-64 max-w-full min-w-0 items-center gap-2 rounded-md border border-border bg-surface px-2 has-[input:focus-visible]:focus-ring lg:ml-auto');
  const search = el('input', 'h-full min-w-0 flex-1 bg-transparent type-input-touch text-foreground outline-none placeholder:text-foreground-tertiary md:type-body');
  search.type = 'search';
  search.maxLength = 200;
  search.value = state.search;
  search.placeholder = searchLabel;
  search.setAttribute('aria-label', searchLabel);
  search.addEventListener('input', () => {
    state.search = search.value;
    state.limit = PAGE_SIZE;
    writeUrl();
    renderTab(true);
    // The table draws again, so the field keeps the focus and the caret
    const next = ui.$('input[type="search"]', body);
    next?.focus();
    next?.setSelectionRange(next.value.length, next.value.length);
  });
  searchWrap.append(icon('search', 'size-icon shrink-0 text-foreground-tertiary'), search);
  bar.append(...barLeft, searchWrap);
  const scroller = el('div', 'relative isolate min-h-0 flex-1 overflow-auto');
  scroller.style.maxHeight = 'calc(100dvh - var(--size-topbar) - 19rem)';
  scroller.style.minHeight = '20rem';
  if (empty) {
    const box = el('div', 'flex flex-col items-center gap-2 px-4 py-12 text-center');
    box.append(el('p', 'type-subsection-title', empty.title), el('p', 'max-w-reading type-meta', empty.text));
    if (empty.action) {
      const action = el('button', `mt-2 ${SMALL_BUTTON}`, empty.action.label);
      action.type = 'button';
      action.addEventListener('click', empty.action.run);
      box.append(action);
    }
    scroller.append(box);
  } else scroller.append(table);
  const foot = el('div', 'flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border-subtle px-3 py-2');
  foot.append(el('span', 'type-meta num', footer));
  if (more) {
    const button = el('button', SMALL_BUTTON, more.label);
    button.type = 'button';
    button.addEventListener('click', more.run);
    foot.append(button);
  }
  if (footerRight) {
    const right = el('span', 'ml-auto flex min-w-0 items-center gap-2 type-meta');
    right.append(...[footerRight].flat());
    foot.append(right);
  }
  panel.append(bar, scroller, foot);
  return panel;
}

const term = () => state.search.trim();
const matches = (text) => term() === '' || text.toLowerCase().includes(term().toLowerCase());
const clearSearch = { label: 'Clear search', run: () => set({ search: '' }) };

// -------------------------------------------------------------------------------------------------
// Overview

/** Charts are mounted once their card is in the page, so ECharts measures a host that has a size. */
const mounts = [];
const shownPlatforms = () => PLATFORMS.filter((platform) => state.platform === 'all' || state.platform === platform.id);

function legendOf(platforms) {
  const legend = el('div', 'flex flex-wrap items-center gap-x-4 gap-y-1 pt-2');
  platforms.forEach((platform) => {
    const item = el('span', 'inline-flex items-center gap-2 type-meta');
    const swatch = el('span', 'h-0 w-4 border-t-2 border-solid');
    swatch.style.borderColor = `var(--${platform.token})`;
    swatch.setAttribute('aria-hidden', 'true');
    item.append(swatch, el('span', '', platform.api ? `${platform.label} (API)` : platform.label));
    legend.append(item);
  });
  return legend;
}

function trendCard() {
  const platforms = shownPlatforms();
  const series = platforms.map((platform) => ({ platform, values: summaryOf(platform.id).weekly.map((week) => (week.answers === 0 ? null : week.searched / week.answers)) }));
  const host = chartHost(232, `Share of answers that ran a search, per weekly run from ${WEEKS[0]} to ${WEEKS.at(-1)}. ${series.map((entry) => `${entry.platform.label}: ${entry.values.map((value) => (value === null ? 'n/a' : pct0(value))).join(', ')}`).join('. ')}.`);
  host.dataset.chart = 'fanout-trend';
  mounts.push(() =>
    mountChart(host, () =>
      richLineOption({
        labels: WEEKS,
        lines: series.map((entry) => ({ name: entry.platform.label, token: entry.platform.token, values: entry.values })),
        boundary: PERIOD_START,
        min: 0,
        max: 1,
        tooltipFormat: (value) => (value === null ? 'n/a' : pct0(value)),
      }),
    ),
  );
  const note = el('p', 'pt-2 type-meta', `The fan-out queries were captured once, on ${CAPTURE.fetched}. The eight weekly runs are sample data built from that capture; the period is the last four.`);
  return cardFrame({ key: 'fo.trend', title: 'Answers that ran a search', meta: `weekly runs, ${WEEKS[0]} to ${WEEKS.at(-1)}`, body: [host, legendOf(platforms), note] });
}

function histogramCard(data) {
  const bins = histogramOf(state.platform);
  const rows = HISTOGRAM_BINS.map((label, index) => ({
    label: index === 0 ? 'None' : label,
    value: data.answers === 0 ? null : bins[index] / data.answers,
    note: formatInteger(bins[index]),
    barToken: index === 0 ? 'chart-other' : 'chart-1',
    tip: `${answersText(bins[index])} of ${formatInteger(data.answers)} ${index === 0 ? 'issued no fan-out query' : `issued ${label} ${index === 1 ? 'fan-out query' : 'fan-out queries'}`}`,
  }));
  // Bins past the widest fan-out are left out: they would be empty lines
  const shown = rows.slice(0, Math.max(2, bins.findLastIndex((count) => count > 0) + 1));
  return cardFrame({ key: 'fo.histogram', title: 'Fan-out queries per answer', meta: `share of ${answersText(data.answers)}`, body: barList(shown, { always: true }) });
}

/** Opens another tab of the page with filters set. They go in the query string, which is where the page reads them. */
function goTo(tab, patch = {}) {
  Object.assign(state, patch);
  writeUrl();
  location.hash = `#/fanout/${tab}`;
}

/** A link to another tab of the page. */
function linkButton(text, tab, patch = {}) {
  const open = el('button', 'type-body text-link hover:underline mt-2 self-start rounded-sm focus-visible:focus-ring', text);
  open.type = 'button';
  open.addEventListener('click', () => goTo(tab, patch));
  return open;
}

/** Which tracked brands the platforms search for by name. A click lists the fan-out queries that name the brand. */
function brandsCard(data) {
  const rows = brandRows(state.platform)
    .slice(0, 8)
    .map((brand) => ({
      label: brand.name,
      value: brand.of === 0 ? null : brand.queries / brand.of,
      note: formatInteger(brand.queries),
      strong: brand.own,
      barToken: brand.token,
      tip: `${queriesText(brand.queries)} of ${formatInteger(brand.of)} name ${brand.name}. Open them`,
      onClick: () => goTo('queries', { search: brand.name.split(' ')[0].toLowerCase(), show: 'all' }),
    }));
  const body = data.distinct === 0 ? emptyBody('No fan-out query in this period', 'No answer ran a search. Choose a longer period or wait for the next run.') : [barList(rows, { always: true }), linkButton(`All ${queriesText(data.distinct)}`, 'queries')];
  return cardFrame({ key: 'fo.brands', title: 'Brands the fan-out queries name', meta: `share of ${queriesText(data.distinct)}`, body });
}

function wordingCard(data) {
  const words = addedWords(state.platform).slice(0, 6);
  const rows = words.map((entry) => ({
    label: `"${entry.word}"`,
    value: entry.queries / entry.of,
    note: formatInteger(entry.queries),
    barToken: 'chart-1',
    tip: `${queriesText(entry.queries)} of ${formatInteger(entry.of)} hold "${entry.word}" although none of their prompts do`,
  }));
  const list = el('dl', 'mt-3 grid grid-cols-2 gap-3 border-t border-border-subtle pt-3 @md:grid-cols-4');
  intents(state.platform).forEach((entry) => list.append(kv(entry.intent, pct0(entry.queries / entry.of))));
  return cardFrame({
    key: 'fo.wording',
    title: 'What the platforms add to your prompts',
    meta: `share of ${queriesText(data.distinct)}`,
    body: rows.length === 0 ? emptyBody('Nothing to compare', 'No fan-out query in this period.') : [barList(rows, { always: true }), list],
  });
}

function funnelCard(data) {
  const rows = [
    { label: 'Answers that ran a search', value: data.searched, barToken: 'chart-bar-neutral' },
    { label: 'Your site retrieved', value: data.ownRetrieved, barToken: 'chart-1', note: data.searched === 0 ? undefined : pct0(data.ownRetrieved / data.searched) },
    { label: 'Your site cited', value: data.ownCited, barToken: 'chart-1', note: data.searched === 0 ? undefined : pct0(data.ownCited / data.searched) },
  ];
  const gap = data.ownRetrieved - data.ownCited;
  const note = el('p', 'pt-2 type-meta');
  note.append(el('span', 'num type-body-strong text-foreground', formatInteger(gap)), ` ${gap === 1 ? 'answer' : 'answers'} retrieved one of your pages and cited someone else. `);
  return cardFrame({ key: 'fo.funnel', title: 'Your site in these searches', meta: 'answers', body: [barList(rows, { always: true, valueText: formatInteger, max: Math.max(data.searched, 1) }), note, linkButton('Fan-out queries where you are retrieved, not cited', 'queries', { show: 'uncited' })] });
}

function domainsCard(data) {
  const all = pageRows(state.platform, 'domain');
  const own = all.find((row) => row.type === 'own');
  // Your site is always in the list: when it is not among the first seven it takes the last line
  const domains = own && all.indexOf(own) >= 7 ? [...all.slice(0, 6), own] : all.slice(0, 7);
  const rows = domains.map((row) => {
    const tr = el('tr', 'h-row-compact border-t border-border-subtle');
    const name = el('td', 'pl-4 pr-2 min-w-0');
    name.append(el('span', `block truncate ${row.type === 'own' ? 'type-body-strong text-primary-text' : 'text-foreground'}`, row.domain));
    const type = el('td', 'px-2');
    type.append(typeCell(row.type));
    tr.append(name, type, el('td', `px-2 num text-right text-foreground ${citedOnly() ? 'pr-4' : ''}`, formatInteger(row.retrieved)));
    if (!citedOnly()) tr.append(el('td', 'px-2 pr-4 num text-right text-foreground-secondary', pct0(row.cited / row.retrieved)));
    tr.dataset.tip = citedOnly() ? `${row.domain}: cited in ${answersText(row.cited)}` : `${row.domain}: retrieved in ${answersText(row.retrieved)}, cited in ${formatInteger(row.cited)} of them`;
    return tr;
  });
  const table = miniTable([{ label: 'Domain' }, { label: 'Domain type', className: 'w-36' }, { label: citedOnly() ? 'Cited' : 'Retrieved', className: 'w-24 text-right' }, ...(citedOnly() ? [] : [{ label: 'Then cited', className: 'w-24 text-right' }])], rows);
  const foot = el('div', 'px-4 pb-3');
  foot.append(linkButton('All retrieved pages', 'pages'));
  return cardFrame({ key: 'fo.domains', title: 'Where the searches land', meta: `answers, of ${formatInteger(data.searched)} that searched`, body: rows.length === 0 ? emptyBody('No page retrieved', 'No answer ran a search in this period.') : [table, foot], flush: rows.length > 0 });
}

function platformsCard() {
  const cell = (text, className = 'text-foreground') => el('td', `px-2 num text-right ${className}`, text);
  const rows = PLATFORMS.map((platform) => {
    const data = summaryOf(platform.id);
    const tr = el('tr', 'h-row-compact border-t border-border-subtle');
    const name = el('td', 'pl-4 pr-2');
    const label = el('span', 'inline-flex items-center gap-2 text-foreground');
    label.append(engineMark(platform.logo), platform.label);
    if (platform.api) {
      const badge = el('span', NEUTRAL_BADGE, 'API');
      badge.dataset.tip = API_TIP;
      label.append(badge);
    }
    name.append(label);
    const last = cell(data.searched === 0 ? 'n/a' : pct0(data.ownRetrieved / data.searched));
    last.classList.add('pr-4');
    const read = el('td', 'px-2 text-foreground-secondary', platform.read);
    read.dataset.tip = `Asked through DataForSEO on ${CAPTURE.fetched}. Model: ${CAPTURE.models[platform.id] ?? 'not reported'}.`;
    tr.append(name, read, cell(formatInteger(data.answers)), cell(pct0(data.searched / data.answers)), cell(formatDecimal(data.perAnswer, 1)), cell(formatInteger(data.distinct)), last);
    return tr;
  });
  NOT_SHOWN.forEach((platform) => {
    const tr = el('tr', 'h-row-compact border-t border-border-subtle');
    const name = el('td', 'pl-4 pr-2');
    const label = el('span', 'inline-flex items-center gap-2 text-foreground');
    label.append(engineMark(platform.logo), platform.label);
    name.append(label);
    const why = el('td', 'px-2 pr-4 text-foreground-tertiary', 'Does not show the searches it runs');
    why.colSpan = 6;
    why.dataset.tip = 'Not shown is not the same as none: the platform searches, and no provider exposes what it searched.';
    tr.append(name, why);
    rows.push(tr);
  });
  const right = 'w-32 text-right';
  const table = miniTable([{ label: 'Platform' }, { label: 'Read from', className: 'w-36' }, { label: 'Answers', className: right }, { label: 'Ran a search', className: right }, { label: 'Per answer', className: right }, { label: 'Fan-out queries', className: right }, { label: 'Your site retrieved', className: 'w-40 text-right' }], rows);
  const scroller = el('div', 'overflow-x-auto');
  table.style.minWidth = '52rem';
  scroller.append(table);
  return cardFrame({ key: 'fo.platforms', title: 'By platform', meta: 'the period, every platform the project asks', body: scroller, flush: true });
}

function renderOverview(data) {
  const grid = el('div', 'grid grid-cols-1 @2xl:grid-cols-12 gap-3');
  const wrap = el('div', '@container');
  const place = (card, span) => {
    card.classList.add(span);
    grid.append(card);
  };
  place(trendCard(), '@2xl:col-span-7');
  place(histogramCard(data), '@2xl:col-span-5');
  place(brandsCard(data), '@2xl:col-span-7');
  place(wordingCard(data), '@2xl:col-span-5');
  place(funnelCard(data), '@2xl:col-span-5');
  place(domainsCard(data), '@2xl:col-span-7');
  place(platformsCard(), '@2xl:col-span-12');
  wrap.append(grid);
  body.replaceChildren(wrap);
  mounts.splice(0).forEach((mount) => mount());
}

// -------------------------------------------------------------------------------------------------
// Fan-out queries

function queryColumns(total, top) {
  const first = {
    key: 'text',
    label: 'Fan-out query',
    width: null,
    sortable: true,
    cell: (row) => {
      const line = el('span', 'flex min-w-0 items-center gap-2');
      const text = el('span', 'min-w-0 truncate text-foreground', row.text);
      text.dataset.tip = row.text;
      line.append(text);
      if (row.isNew) {
        const badge = el('span', NEW_BADGE, 'New');
        badge.dataset.tip = `First seen ${WEEKS[row.first]}. Not issued in the four weeks before this period.`;
        line.append(badge);
      }
      return line;
    },
  };
  const answers = {
    key: 'answers',
    label: 'Answers',
    width: 168,
    sortable: true,
    tip: `Answers that issued it, of the ${formatInteger(total)} that ran a search`,
    cell: (row) => {
      const cell = barCell(row.answers, top, 'chart-1');
      cell.dataset.tip = `In ${formatInteger(row.answers)} of ${answersText(total)} that ran a search (${formatPercent(row.answers / total)})`;
      return cell;
    },
  };
  const platforms = state.platform === 'all' ? [{ key: 'platforms', label: 'Platform', width: 92, cell: (row) => platformMarks(row.platforms) }] : [];
  const sets = {
    summary: [
      answers,
      {
        key: 'trend',
        label: 'Trend',
        width: 116,
        tip: `Answers that issued it in each weekly run, ${WEEKS[0]} to ${WEEKS.at(-1)}`,
        cell: (row) => {
          const wrap = el('span', 'block w-20');
          wrap.append(sparkline(row.weekly, { height: 22, label: `Answers per run: ${row.weekly.join(', ')}` }));
          return wrap;
        },
      },
      { key: 'prompts', label: 'Prompts', width: 96, sortable: true, tip: 'Prompts whose answers issued it', cell: (row) => el('span', 'num text-foreground', formatInteger(row.prompts.length)) },
      ...platforms,
      { key: 'own', label: 'Your site', width: 208, sortable: true, tip: 'Whether the answers that issued it retrieved or cited one of your pages', cell: ownCell },
      { key: 'rank', label: 'Google rank', width: 120, sortable: true, tip: 'Where your site ranks on Google for the same search. Sample data.', cell: (row) => rankCell(row.google) },
      { key: 'last', label: 'Last seen', width: 104, sortable: true, cell: (row) => el('span', 'text-foreground-secondary whitespace-nowrap', WEEKS[row.last]) },
    ],
    wording: [
      answers,
      {
        key: 'added',
        label: 'Added to the prompt',
        width: 216,
        tip: 'Words in the fan-out query that none of its prompts hold',
        cell: (row) => {
          if (row.added.length === 0) return el('span', 'text-foreground-tertiary', 'Nothing added');
          const line = el('span', 'flex min-w-0 items-center gap-1.5');
          row.added.slice(0, 3).forEach((word) => line.append(el('span', NEUTRAL_BADGE, word)));
          if (row.added.length > 3) line.append(el('span', COUNT_BADGE, `+${row.added.length - 3}`));
          return line;
        },
      },
      { key: 'intent', label: 'Intent', width: 132, sortable: true, tip: 'Read from the wording by rule', cell: (row) => el('span', 'text-foreground-secondary', row.intent) },
      {
        key: 'brands',
        label: 'Brands named',
        width: 176,
        tip: 'Tracked brands the fan-out query names',
        cell: (row) => (row.brands.length === 0 ? el('span', 'text-foreground-tertiary', 'None') : el('span', `block truncate ${row.brands.some((brand) => brand.own) ? 'type-body-strong text-primary-text' : 'text-foreground-secondary'}`, row.brands.map((brand) => brand.name).join(', '))),
      },
      { key: 'words', label: 'Words', width: 88, sortable: true, cell: (row) => el('span', 'num text-foreground-secondary', formatInteger(row.words)) },
      {
        key: 'stability',
        label: 'Issued again',
        width: 124,
        sortable: true,
        tip: 'How often its prompts lead to it when they search: 100% means every searching answer issued it',
        cell: (row) => el('span', 'num text-foreground-secondary', row.stability === null ? 'n/a' : pct0(row.stability)),
      },
    ],
    retrieval: [
      answers,
      { key: 'own', label: 'Your site', width: 208, sortable: true, tip: 'Whether the answers that issued it retrieved or cited one of your pages', cell: ownCell },
      { key: 'pages', label: citedOnly() ? 'Pages cited' : 'Pages retrieved', width: 132, sortable: true, tip: citedOnly() ? 'Different pages cited in the answers that issued it' : 'Different pages retrieved in the answers that issued it', cell: (row) => el('span', 'num text-foreground', formatInteger(row.pages.length)) },
      !citedOnly() && {
        key: 'cited',
        label: 'Then cited',
        width: 112,
        sortable: true,
        tip: 'The share of those pages an answer went on to cite',
        cell: (row) => el('span', 'num text-foreground-secondary', row.pages.length === 0 ? 'n/a' : pct0(row.pages.filter((page) => page.cited > 0).length / row.pages.length)),
      },
      {
        key: 'domains',
        label: 'Retrieved most',
        width: 248,
        tip: 'The domains retrieved in the most answers that issued it. The data does not say which fan-out query found which page.',
        cell: (row) => {
          const line = el('span', 'flex min-w-0 items-center gap-2');
          if (row.domains.length === 0) return el('span', 'text-foreground-tertiary', 'None');
          line.append(el('span', 'min-w-0 truncate text-foreground-secondary', row.domains.slice(0, 2).map((domain) => domain.domain).join(', ')));
          if (row.domains.length > 2) line.append(el('span', COUNT_BADGE, `+${row.domains.length - 2}`));
          return line;
        },
      },
    ],
    google: [
      answers,
      { key: 'rank', label: 'Google rank', width: 124, sortable: true, tip: 'Where your site ranks on Google for the same search', cell: (row) => rankCell(row.google) },
      { key: 'volume', label: 'Volume', width: 104, sortable: true, tip: 'Monthly Google search volume of the same search', cell: (row) => el('span', 'num text-foreground', formatInteger(row.google.volume)) },
      { key: 'top', label: 'Ranks first', width: 184, tip: 'The domain in the first Google result', cell: (row) => el('span', 'block truncate text-foreground-secondary', row.google.top[0] ?? 'n/a') },
      {
        key: 'tracked',
        label: 'Keyword',
        width: 148,
        sortable: true,
        tip: 'Whether the project tracks this search as a keyword',
        cell: (row) => {
          if (row.google.tracked) return el('span', 'text-foreground-secondary', 'Tracked');
          const add = el('button', 'inline-flex h-6 items-center gap-1 rounded-sm px-1.5 type-body text-link hover:bg-surface-hover focus-visible:focus-ring');
          add.type = 'button';
          add.dataset.previewNote = `Adding "${row.text}" as a keyword`;
          add.setAttribute('aria-label', `Track ${row.text} as a keyword`);
          add.append(icon('plus', 'size-icon-sm'), 'Track');
          add.addEventListener('click', (event) => event.stopPropagation());
          return add;
        },
      },
    ],
  };
  return [first, ...sets[state.columns]].filter(Boolean);
}

const OWN_ORDER = { cited: 2, retrieved: 1, none: 0 };
const queryValue = (row, key) =>
  ({
    text: row.text,
    prompts: row.prompts.length,
    own: OWN_ORDER[row.own] * 100000 + (row.own === 'cited' ? row.ownCited : row.ownRetrieved),
    // Beyond depth sorts after every rank
    rank: -(row.google.rank ?? 1000),
    volume: row.google.volume,
    tracked: row.google.tracked ? 1 : 0,
    pages: row.pages.length,
    cited: row.pages.length === 0 ? 0 : row.pages.filter((page) => page.cited > 0).length / row.pages.length,
    stability: row.stability ?? 0,
  })[key] ?? row[key];

function renderQueries(data) {
  const all = queryRows(state.platform);
  const show = SHOWS.find((entry) => entry.id === state.show);
  const visible = sorted(all.filter((row) => show.test(row) && matches(row.text)), state.querySort, queryValue);
  const shown = visible.slice(0, state.limit);
  queryOrder = visible.map((row) => row.id);

  const showSelect = createSelect({
    name: 'Show',
    options: SHOWS.map((entry) => ({ id: entry.id, label: entry.label, note: formatInteger(all.filter(entry.test).length) })),
    get: () => state.show,
    set: (id) => set({ show: id }),
    width: 'min-w-72',
    showName: false,
  });
  showSelect.trigger.classList.replace('h-control', 'h-control-sm');
  const columns = segmented('Columns', COLUMN_SETS, state.columns, (id) => set({ columns: id, limit: state.limit }));
  // The Google figures come from a check that is not built yet, so the sets that show them say so
  const sample = state.columns === 'google' || state.columns === 'summary' ? sampleBadge() : null;
  if (sample) sample.dataset.tip = state.columns === 'google' ? 'The Google columns are drawn from sample data until that check is collected' : 'Google rank is drawn from sample data until that check is collected';

  const table = buildTable({
    columns: queryColumns(data.searched, Math.max(...all.map((row) => row.answers), 1)),
    rows: shown,
    sort: state.querySort,
    onSort: (next) => set({ querySort: next }),
    open: (row, opener) => ui.openInspector(row.id, opener, 'fo-query'),
    openLabel: (row) => row.text,
  });
  const empty =
    visible.length > 0
      ? null
      : term() !== ''
        ? { title: 'No fan-out query matches', text: `No fan-out query contains "${term()}".`, action: clearSearch }
        : data.searched === 0
          ? { title: 'No answer issued a fan-out query', text: `${answersText(data.answers)} collected in this period, and none ran a search.` }
          : { title: `None: ${show.label.toLowerCase()}`, text: 'No fan-out query in this scope fits the choice.', action: { label: 'Show all fan-out queries', run: () => set({ show: 'all' }) } };
  body.replaceChildren(
    tablePanel({
      barLeft: [showSelect.trigger, columns],
      searchLabel: 'Search fan-out queries',
      table,
      empty,
      footer: shown.length < visible.length ? `${formatInteger(shown.length)} of ${queriesText(visible.length)}` : queriesText(visible.length),
      more: shown.length < visible.length ? { label: 'Show more', run: () => set({ limit: state.limit + PAGE_SIZE }) } : null,
      footerRight: [...(sample ? [sample] : []), `${scopeName()}, ${WEEKS[PERIOD_START]} to ${WEEKS.at(-1)}`],
    }),
  );
}

// -------------------------------------------------------------------------------------------------
// Prompts

function renderPrompts() {
  const rows = promptRows(state.platform);
  const value = (row, key) => ({ text: row.text, group: row.group, share: row.answers === 0 ? 0 : row.searched / row.answers, perAnswer: row.perAnswer ?? 0, steady: row.steady ?? -1 })[key] ?? row[key];
  const visible = sorted(rows.filter((row) => matches(`${row.text} ${row.group}`)), state.promptSort, value);
  const shown = visible.slice(0, state.limit);
  promptOrder = visible.map((row) => row.id);
  const columns = [
    {
      key: 'text',
      label: 'Prompt',
      width: null,
      sortable: true,
      cell: (row) => {
        const text = el('span', 'min-w-0 truncate text-foreground', row.text);
        text.dataset.tip = row.text;
        return text;
      },
    },
    { key: 'group', label: 'Group', width: 132, sortable: true, cell: (row) => el('span', 'block truncate text-foreground-secondary', row.group) },
    {
      key: 'share',
      label: 'Ran a search',
      width: 120,
      sortable: true,
      tip: 'Answers of the prompt that ran at least one search',
      cell: (row) => {
        const cell = el('span', `num ${row.searched === 0 ? 'text-foreground-tertiary' : 'text-foreground'}`, `${formatInteger(row.searched)} of ${formatInteger(row.answers)}`);
        if (row.searched === 0) cell.dataset.tip = 'Every answer in the period was written without a search.';
        return cell;
      },
    },
    { key: 'perAnswer', label: 'Per answer', width: 104, sortable: true, tip: 'Fan-out queries per answer that searched', cell: (row) => el('span', 'num text-foreground', row.perAnswer === null ? 'n/a' : formatDecimal(row.perAnswer, 1)) },
    { key: 'distinct', label: 'Fan-out queries', width: 128, sortable: true, tip: 'Different fan-out queries its answers issued', cell: (row) => el('span', 'num text-foreground', formatInteger(row.distinct)) },
    {
      key: 'steady',
      label: 'Same every run',
      width: 128,
      sortable: true,
      tip: 'The share of its fan-out queries that every searching answer on the same platform issued. A low share means the prompt fans out differently each time.',
      cell: (row) => el('span', 'num text-foreground-secondary', row.steady === null ? 'n/a' : pct0(row.steady)),
    },
    { key: 'top', label: 'Issued most', width: 248, cell: (row) => el('span', `block truncate ${row.top ? 'text-foreground-secondary' : 'text-foreground-tertiary'}`, row.top ? row.top.text : 'No search') },
  ];
  const table = buildTable({ columns, rows: shown, sort: state.promptSort, onSort: (next) => set({ promptSort: next }), open: (row, opener) => ui.openInspector(row.id, opener, 'fo-prompt'), openLabel: (row) => row.text });
  const empty = visible.length === 0 ? { title: 'No prompt matches', text: `No prompt or group contains "${term()}".`, action: clearSearch } : null;
  const silent = rows.filter((row) => row.searched === 0).length;
  const note = el('p', 'type-meta num');
  note.append(el('span', 'type-body-strong text-foreground', formatInteger(silent)), ` of ${count(rows.length, 'prompt', 'prompts')} never led to a search on ${scopeName()}`);
  body.replaceChildren(
    tablePanel({
      barLeft: [note],
      searchLabel: 'Search prompts',
      table,
      empty,
      footer: shown.length < visible.length ? `${formatInteger(shown.length)} of ${count(visible.length, 'prompt', 'prompts')}` : count(visible.length, 'prompt', 'prompts'),
      more: shown.length < visible.length ? { label: 'Show more', run: () => set({ limit: state.limit + PAGE_SIZE }) } : null,
      footerRight: `${scopeName()}, ${WEEKS[PERIOD_START]} to ${WEEKS.at(-1)}`,
    }),
  );
}

// -------------------------------------------------------------------------------------------------
// Pages: what the searches retrieved

function renderPages(data) {
  const all = pageRows(state.platform, state.level);
  const owner = OWNERS.find((entry) => entry.id === state.owner);
  const value = (row, key) => ({ name: row.id, type: typeLabel(row.type), share: row.cited / row.retrieved })[key] ?? row[key];
  const visible = sorted(all.filter((row) => owner.test(row) && matches(row.id)), state.pageSort, value);
  const shown = visible.slice(0, state.limit);
  const top = Math.max(...all.map((row) => row.retrieved), 1);
  const noun = state.level === 'domain' ? ['domain', 'domains'] : ['page', 'pages'];
  const columns = [
    {
      key: 'name',
      label: state.level === 'domain' ? 'Domain' : 'Page',
      width: null,
      sortable: true,
      cell: (row) => {
        const node = el('span', `block min-w-0 truncate ${row.type === 'own' ? 'type-body-strong text-primary-text' : 'text-foreground'}`);
        if (row.url) node.append(el('span', row.type === 'own' ? '' : 'text-foreground-tertiary', hostOf(row.url)), pathOf(row.url));
        else node.append(row.domain);
        node.dataset.tip = row.url ?? row.domain;
        return node;
      },
    },
    { key: 'type', label: 'Domain type', width: 156, sortable: true, cell: (row) => typeCell(row.type) },
    { key: 'retrieved', label: citedOnly() ? 'Cited' : 'Retrieved', width: 176, sortable: true, tip: citedOnly() ? `Answers that cited it, of the ${formatInteger(data.searched)} that ran a search` : `Answers whose searches brought it back, of the ${formatInteger(data.searched)} that ran a search`, cell: (row) => barCell(row.retrieved, top, TYPE_TOKEN[row.type]) },
    !citedOnly() && { key: 'cited', label: 'Cited', width: 96, sortable: true, tip: 'Of those answers, the ones that went on to cite it', cell: (row) => el('span', 'num text-foreground', formatInteger(row.cited)) },
    !citedOnly() && {
      key: 'share',
      label: 'Then cited',
      width: 112,
      sortable: true,
      tip: 'Cited, divided by retrieved',
      cell: (row) => el('span', `num ${row.cited === 0 ? 'text-foreground-tertiary' : 'text-foreground-secondary'}`, pct0(row.cited / row.retrieved)),
    },
    { key: 'queries', label: 'Fan-out queries', width: 136, sortable: true, tip: 'Different fan-out queries issued in the answers that retrieved it. The data does not say which one found it.', cell: (row) => el('span', 'num text-foreground-secondary', formatInteger(row.queries)) },
    ...(state.platform === 'all' ? [{ key: 'platforms', label: 'Platform', width: 92, cell: (row) => platformMarks(row.platforms) }] : []),
  ].filter(Boolean);
  const level = segmented('List by', LEVELS, state.level, (id) => set({ level: id, pageSort: { key: 'retrieved', dir: 'desc' } }));
  const ownerSelect = createSelect({ name: 'Show', options: OWNERS.map((entry) => ({ id: entry.id, label: entry.label, note: formatInteger(all.filter(entry.test).length) })), get: () => state.owner, set: (id) => set({ owner: id }), width: 'min-w-64', showName: false });
  ownerSelect.trigger.classList.replace('h-control', 'h-control-sm');
  const table = buildTable({ columns, rows: shown, sort: state.pageSort, onSort: (next) => set({ pageSort: next }) });
  const empty =
    visible.length > 0
      ? null
      : term() !== ''
        ? { title: `No ${noun[0]} matches`, text: `No ${noun[0]} contains "${term()}".`, action: clearSearch }
        : data.searched === 0
          ? { title: 'Nothing retrieved', text: 'No answer ran a search in this period.' }
          : { title: `No ${noun[0]} fits`, text: 'Nothing retrieved in this scope fits the choice.', action: { label: 'Show all domain types', run: () => set({ owner: 'all' }) } };
  body.replaceChildren(
    tablePanel({
      barLeft: [level, ownerSelect.trigger],
      searchLabel: state.level === 'domain' ? 'Search domains' : 'Search pages',
      table,
      empty,
      footer: shown.length < visible.length ? `${formatInteger(shown.length)} of ${count(visible.length, ...noun)}` : count(visible.length, ...noun),
      more: shown.length < visible.length ? { label: 'Show more', run: () => set({ limit: state.limit + PAGE_SIZE }) } : null,
      footerRight: citedOnly() ? `Cited by ${scopeName()}. Its API lists no page it retrieved and left out.` : `Retrieved by the searches of ${scopeName()}`,
    }),
  );
}

// -------------------------------------------------------------------------------------------------
// Drawers: a fan-out query, and a prompt with what each run searched

function header({ title: text, context, platforms }) {
  ui.$('#inspector-title').textContent = text;
  const badge = el('span', `${NEUTRAL_BADGE} gap-1.5`);
  platforms.forEach((id) => badge.append(engineMark(platformOf(id).logo)));
  badge.append(platforms.map((id) => (platformOf(id).api ? `${platformOf(id).label} (API)` : platformOf(id).label)).join(', '));
  ui.$('[data-inspector-badges]', inspector).replaceChildren(badge);
  ui.$('[data-inspector-context]', inspector).textContent = context;
}

const place = (order, id) => (order.indexOf(id) >= 0 ? ` · ${order.indexOf(id) + 1} of ${order.length}` : '');
const association = () => el('p', 'px-4 py-3 type-meta', 'These pages were retrieved in answers that issued this fan-out query. The data does not say which fan-out query found which page.');

function fillQuery(id) {
  const row = queryRows(state.platform).find((entry) => entry.id === id);
  const detail = queryDetail(id, state.platform);
  const data = summaryOf(state.platform);
  header({ title: row.text, context: `Fan-out query${place(queryOrder, id)} · ${answersText(row.answers)}`, platforms: row.platforms });

  // Summary
  const facts = el('dl', 'grid grid-cols-3 gap-x-3 gap-y-4');
  facts.append(
    kv('Answers', formatInteger(row.answers), el('span', 'type-meta', pct0(row.answers / data.searched))),
    kv('Prompts', formatInteger(row.prompts.length)),
    kv('Issued again', row.stability === null ? 'n/a' : pct0(row.stability)),
    kv('First seen', WEEKS[row.first]),
    kv('Last seen', WEEKS[row.last]),
    kv('Intent', row.intent),
  );
  const added = el('div', 'mt-4 flex flex-wrap items-center gap-1.5 border-t border-border-subtle pt-3');
  added.append(el('span', 'type-label text-foreground-tertiary mr-1', 'Added to the prompt'));
  if (row.added.length === 0) added.append(el('span', 'type-meta', 'Nothing'));
  row.added.forEach((word) => added.append(el('span', NEUTRAL_BADGE, word)));
  const host = chartHost(168, `Answers that issued it per weekly run. ${detail.weeklyByPlatform.map((entry) => `${entry.platform.label}: ${entry.values.join(', ')}`).join('. ')}.`);
  const besideRows = detail.beside.slice(0, 6).map((entry) => ({ label: entry.text, value: entry.answers, onClick: (opener) => ui.openInspector(entry.id, opener, 'fo-query') }));
  panelOf('fo-query-summary').replaceChildren(
    cardFrame({ key: 'fo.query.facts', title: 'This fan-out query', meta: row.isNew ? 'new this period' : undefined, body: [facts, added] }),
    cardFrame({ key: 'fo.query.trend', title: 'Answers by run', meta: `${WEEKS[0]} to ${WEEKS.at(-1)}`, body: [host, legendOf(detail.weeklyByPlatform.map((entry) => entry.platform))] }),
    cardFrame({ key: 'fo.query.beside', title: 'Issued in the same answers', meta: 'answers', body: besideRows.length === 0 ? emptyBody('Issued alone', 'No other fan-out query was issued in these answers.') : rankList(besideRows, { token: 'chart-bar-neutral' }) }),
  );
  const top = Math.max(1, ...detail.weeklyByPlatform.flatMap((entry) => entry.values));
  mountChart(host, () =>
    richLineOption({
      labels: WEEKS,
      lines: detail.weeklyByPlatform.map((entry) => ({ name: entry.platform.label, token: entry.platform.token, values: entry.values })),
      boundary: PERIOD_START,
      min: 0,
      max: Math.ceil((top + 1) / 5) * 5,
      format: (value) => String(value),
      tooltipFormat: (value) => (value === null ? 'n/a' : answersText(value)),
    }),
  );

  // Prompts
  const promptRowsOf = detail.prompts.map((prompt) => {
    const tr = el('tr', 'h-row-compact border-t border-border-subtle hover:bg-surface-hover');
    const name = el('td', 'pl-4 pr-2 min-w-0');
    const button = el('button', 'w-full min-w-0 text-left truncate text-foreground rounded-sm hover:underline focus-visible:focus-ring', prompt.text);
    button.type = 'button';
    button.dataset.tip = `${prompt.text}. Open what its runs searched`;
    button.addEventListener('click', () => ui.openInspector(prompt.id, button, 'fo-prompt'));
    name.append(button);
    tr.append(name, el('td', 'px-2 pr-4 num text-right text-foreground', formatInteger(prompt.answers)));
    return tr;
  });
  panelOf('fo-query-prompts').replaceChildren(
    cardFrame({ key: 'fo.query.prompts', title: 'Prompts whose answers issued it', meta: count(promptRowsOf.length, 'prompt', 'prompts'), body: miniTable([{ label: 'Prompt' }, { label: 'Answers', className: 'w-24 text-right' }], promptRowsOf), flush: true }),
  );

  // Pages
  const pageRowsOf = row.pages.map((page) => {
    const tr = el('tr', 'h-row-compact border-t border-border-subtle');
    const name = el('td', 'pl-4 pr-2 min-w-0');
    const text = el('span', `block truncate ${page.type === 'own' ? 'type-body-strong text-primary-text' : 'text-foreground'}`);
    text.append(el('span', page.type === 'own' ? '' : 'text-foreground-tertiary', page.domain), pathOf(page.url));
    text.dataset.tip = `${page.url} (${typeLabel(page.type)})`;
    name.append(text);
    tr.append(name, el('td', 'px-2 num text-right text-foreground', formatInteger(page.retrieved)), el('td', `px-2 pr-4 num text-right ${page.cited === 0 ? 'text-foreground-tertiary' : 'text-foreground'}`, formatInteger(page.cited)));
    return tr;
  });
  const standing = el('dl', 'grid grid-cols-3 gap-3');
  standing.append(kv('Your site', OWN_STATE[row.own].label === 'Retrieved, not cited' ? 'Not cited' : OWN_STATE[row.own].label), kv('Retrieved', formatInteger(row.ownRetrieved), el('span', 'type-meta', `of ${formatInteger(row.answers)}`)), kv('Cited', formatInteger(row.ownCited), el('span', 'type-meta', `of ${formatInteger(row.answers)}`)));
  panelOf('fo-query-pages').replaceChildren(
    cardFrame({ key: 'fo.query.own', title: 'Your site in these answers', meta: 'answers', body: standing }),
    cardFrame({
      key: 'fo.query.pages',
      title: 'Retrieved in the same answers',
      meta: count(pageRowsOf.length, 'page', 'pages'),
      body: pageRowsOf.length === 0 ? emptyBody('Nothing retrieved', 'The answers that issued it list no retrieved page.') : [miniTable([{ label: 'Page' }, { label: 'Retrieved', className: 'w-24 text-right' }, { label: 'Cited', className: 'w-20 text-right' }], pageRowsOf), association()],
      flush: pageRowsOf.length > 0,
    }),
  );

  // Google
  const google = el('dl', 'grid grid-cols-3 gap-3');
  google.append(kv('Your rank', row.google.rank === null ? 'Beyond depth' : formatInteger(row.google.rank)), kv('Volume', formatInteger(row.google.volume), el('span', 'type-meta', 'a month')), kv('Keyword', row.google.tracked ? 'Tracked' : 'Not tracked'));
  const track = el('button', `mt-4 self-start ${SMALL_BUTTON}`);
  track.type = 'button';
  track.dataset.previewNote = `Adding "${row.text}" as a keyword`;
  track.append(icon('plus', 'size-icon-sm'), 'Track as a keyword');
  const results = row.google.top.map((domain, index) => {
    const tr = el('tr', 'h-row-compact border-t border-border-subtle');
    tr.append(el('td', 'pl-4 pr-2 num text-foreground-tertiary', formatInteger(index + 1)), el('td', 'px-2 pr-4 min-w-0 truncate text-foreground', domain));
    return tr;
  });
  const why = el('p', 'px-4 py-3 type-meta', 'Google is a stand-in: a platform does not have to search Google. The pages retrieved in the answers are the direct evidence.');
  panelOf('fo-query-google').replaceChildren(
    cardFrame({ key: 'fo.query.google', title: 'The same search on Google', tools: [sampleBadge()], body: [google, ...(row.google.tracked ? [] : [track])] }),
    cardFrame({ key: 'fo.query.results', title: 'First results', tools: [sampleBadge()], body: [miniTable([{ label: 'Rank', className: 'w-16' }, { label: 'Domain' }], results), why], flush: true }),
  );
}

function fillPrompt(id) {
  const prompt = PROMPT_BY_ID.get(id);
  const row = promptRows(state.platform).find((entry) => entry.id === id);
  header({ title: prompt.text, context: `Prompt${place(state.tab === 'prompts' ? promptOrder : [], id)} · ${prompt.topic} · ${formatInteger(row.searched)} of ${answersText(row.answers)} ran a search`, platforms: shownPlatforms().map((platform) => platform.id) });

  const platforms = shownPlatforms();
  const rows = row.queries.map((query) => {
    const tr = el('tr', 'h-row-compact border-t border-border-subtle hover:bg-surface-hover');
    const name = el('td', 'pl-4 pr-2 min-w-0');
    const button = el('button', 'w-full min-w-0 text-left truncate text-foreground rounded-sm hover:underline focus-visible:focus-ring', query.text);
    button.type = 'button';
    button.dataset.tip = `${query.text}. Open the fan-out query`;
    button.addEventListener('click', () => ui.openInspector(query.id, button, 'fo-query'));
    name.append(button);
    tr.append(name, ...platforms.map((platform, index) => el('td', `px-2 num text-right ${index === platforms.length - 1 ? 'pr-4 ' : ''}${query.byPlatform[platform.id] === 0 ? 'text-foreground-tertiary' : 'text-foreground'}`, formatInteger(query.byPlatform[platform.id]))));
    return tr;
  });
  const facts = el('dl', 'grid grid-cols-3 gap-3');
  facts.append(kv('Ran a search', formatInteger(row.searched), el('span', 'type-meta', `of ${formatInteger(row.answers)}`)), kv('Per answer', row.perAnswer === null ? 'n/a' : formatDecimal(row.perAnswer, 1)), kv('Same every run', row.steady === null ? 'n/a' : pct0(row.steady)));
  panelOf('fo-prompt-queries').replaceChildren(
    cardFrame({ key: 'fo.prompt.facts', title: 'How this prompt fans out', meta: scopeName(), body: facts }),
    cardFrame({
      key: 'fo.prompt.queries',
      title: 'Fan-out queries its answers issued',
      meta: 'answers',
      body: rows.length === 0 ? emptyBody('No search', 'Every answer in the period was written without a search.') : miniTable([{ label: 'Fan-out query' }, ...platforms.map((platform) => ({ label: platform.label, className: 'w-20 text-right' }))], rows),
      flush: rows.length > 0,
    }),
  );

  const runs = promptRuns(id, state.platform).map((run) => {
    const list = el('div', 'flex flex-col gap-3');
    run.answers.forEach((answer) => {
      const block = el('div', 'flex min-w-0 gap-2');
      const mark = engineMark(answer.platform.logo);
      mark.classList.add('mt-0.5');
      const lines = el('ul', 'flex min-w-0 flex-1 flex-col gap-1');
      if (answer.queries.length === 0) lines.append(el('li', 'type-body text-foreground-tertiary', `${answer.platform.label} ran no search`));
      answer.queries.forEach((text) => lines.append(el('li', 'type-body text-foreground wrap-anywhere', text)));
      block.append(mark, lines);
      list.append(block);
    });
    return cardFrame({ key: `fo.prompt.run.${run.week}`, title: `Run of ${run.label}`, meta: queriesText(run.answers.reduce((sum, answer) => sum + answer.queries.length, 0)), body: list });
  });
  panelOf('fo-prompt-runs').replaceChildren(...runs);
}

ui.registerInspectorType('fo-query', {
  noun: 'fan-out query',
  back: 'Fan-out queries',
  width: 440,
  defaultTab: 'fo-query-summary',
  has: (id) => queryRows(state.platform).some((row) => row.id === id),
  fill: fillQuery,
  order: () => queryOrder,
});
ui.registerInspectorType('fo-prompt', {
  noun: 'prompt',
  back: 'Fan-out queries',
  width: 440,
  defaultTab: 'fo-prompt-queries',
  has: (id) => promptRows(state.platform).some((row) => row.id === id),
  fill: fillPrompt,
  order: () => promptOrder,
});

/** Fills an open drawer again after the page drew, or closes it when its record is not in this scope. */
function refreshInspector() {
  const open = ui.inspectorState();
  if (!open.open || (open.type !== 'fo-query' && open.type !== 'fo-prompt')) return;
  const present = open.type === 'fo-query' ? queryRows(state.platform).some((row) => row.id === open.id) : promptRows(state.platform).some((row) => row.id === open.id);
  if (present) (open.type === 'fo-query' ? fillQuery : fillPrompt)(open.id);
  else ui.closeInspector(true);
}

// -------------------------------------------------------------------------------------------------
// Drawing

function renderTab(keepFocus = false) {
  const data = summaryOf(state.platform);
  if (!keepFocus) disposeCharts();
  if (state.tab === 'overview') renderOverview(data);
  else if (state.tab === 'queries') renderQueries(data);
  else if (state.tab === 'prompts') renderPrompts();
  else renderPages(data);
  ui.syncActiveRow();
}

function render() {
  if (ui.currentRoute().view !== 'fanout') return;
  platformSelect.refresh();
  renderStrip(summaryOf(state.platform));
  renderTabs();
  renderTab();
  refreshInspector();
}

const tabFromRoute = (section) => (TABS.some((tab) => tab.id === section) ? section : 'overview');

window.addEventListener('preview-route', (event) => {
  if (event.detail.view !== 'fanout') return;
  state.tab = tabFromRoute(event.detail.section);
  state.limit = PAGE_SIZE;
  readUrl();
  render();
});
window.addEventListener('preview-leave', (event) => {
  if (event.detail.from !== 'fanout') return;
  // This page's query must not follow the person to the next page
  disposeCharts();
  history.replaceState(null, '', location.pathname + location.hash);
});

if (ui.currentRoute().view === 'fanout') {
  state.tab = tabFromRoute(ui.currentRoute().section);
  readUrl();
  render();
  // Another page's script clears the shared chart registry while the modules load, so the page draws once more after them
  if (document.readyState !== 'complete') window.addEventListener('load', () => render(), { once: true });
  // A shared link restores the drawer (?inspect=fo-query:<id>, ?inspect=fo-prompt:<id>)
  const shared = new URLSearchParams(location.search).get('inspect') ?? '';
  if (shared.startsWith('fo-query:')) ui.openInspector(shared.slice('fo-query:'.length), undefined, 'fo-query');
  if (shared.startsWith('fo-prompt:')) ui.openInspector(shared.slice('fo-prompt:'.length), undefined, 'fo-prompt');
}
