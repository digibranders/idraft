/* global document, window, location, history, URLSearchParams, navigator */
/**
 * The Site footprint page of the static preview (route #/footprint, tabs #/footprint/pages, /prompts, /competition,
 * /first-party): where AI answers cite the whole site, wherever it appears, not only for the prompts the project tracks.
 *
 * Layout (template T2, as Citations): one toolbar with the scope (Platform, its market) and the source note, the
 * MetricStrip with six measures, the page tabs, then the tab. Overview is a grid of cards; Pages, Prompts and Competition
 * are tables that open the right inspector (440 px). First-party reads the reports Google and Bing publish.
 *
 * The numbers come from fp-data.js, a real read of the DataForSEO LLM Mentions API. It is a modeled sample of AI answers,
 * so the page says so wherever a figure could be taken for a total. Every control writes the address.
 */
import { formatCompact, formatInteger, formatPercent, formatRelativeChange } from './vendor/format/number.js';
import { COVERAGE, DEMAND_BANDS, FETCHED, MARKETS, PLATFORM_IDS, PLATFORM_TOKEN, PROJECT_SITE, SEARCH_CONSOLE, SITE, TRACKED, answerOf, coDomains, competitors, dataOf, demandBands, hostOf, lastSeenMonths, monthly, otherPages, ownPages, ownerOf, pathOf, promptsOf, sections, seriesOf, sourceMix, summary, hasRead, useBrand } from './fp-data.js';
import { chartHost, disposeCharts, mountChart } from './aiov-charts.js';
import { createSelect, platformOptions } from './aiov-controls.js';
import { actionButton, filterBar, topBarGroup } from './top-bar-parts.js';
import { NEUTRAL_BADGE, barList, cardFrame, el, emptyBody, icon, infoButton, moreActions, plural, sampleBadge } from './aiov-parts.js';
import { chartWithTable, richLineOption, ringsOption, ringTable } from './aiov-rich.js';
import { columnsOption } from './fp-charts.js';
import { hideTopbarMarket, showTopbarMarket } from './page-market.js';
import { ESTIMATE_USD, loadAdded, openAddBrandDialog, saveAdded } from './fp-brands.js';
import { APP_TAB_BAR, appTabClass } from './page-tabs.js';

const ui = window.PreviewUI;
const view = ui.$('[data-view="footprint"]');
const inspector = ui.$('#inspector');
const panelOf = (name) => ui.$(`[data-panel="${name}"]`, inspector);

// -------------------------------------------------------------------------------------------------
// State, kept in the address

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'pages', label: 'Pages' },
  { id: 'prompts', label: 'Prompts' },
  { id: 'competition', label: 'Competition' },
  { id: 'first-party', label: 'First-party reports' },
];
const OWNERS = [
  { id: 'own', label: 'Your pages' },
  { id: 'other', label: 'Cited with you' },
];
const DEFAULTS = { platform: 'all', brand: PROJECT_SITE, owner: 'own', search: '' };
/** Brands added on this page by domain (kept in the browser here, with the project in the app). */
let added = loadAdded();
const state = { ...DEFAULTS, tab: 'overview', pageSort: { key: 'answers', dir: 'desc' }, promptSort: { key: 'volume', dir: 'desc' }, domainSort: { key: 'answers', dir: 'desc' } };

function readUrl() {
  const params = new URLSearchParams(location.search);
  state.platform = platformOptions.some((option) => option.id === params.get('platform')) ? params.get('platform') : DEFAULTS.platform;
  state.brand = brandList().some((entry) => entry.domain === params.get('brand')) ? params.get('brand') : DEFAULTS.brand;
  state.owner = OWNERS.some((owner) => owner.id === params.get('owner')) ? params.get('owner') : DEFAULTS.owner;
  state.search = (params.get('q') ?? '').slice(0, 200);
}

function writeUrl() {
  const params = new URLSearchParams();
  if (state.brand !== DEFAULTS.brand) params.set('brand', state.brand);
  if (state.platform !== DEFAULTS.platform) params.set('platform', state.platform);
  if (state.owner !== DEFAULTS.owner) params.set('owner', state.owner);
  if (state.search !== '') params.set('q', state.search);
  // The open drawer keeps its place in the address
  const inspect = new URLSearchParams(location.search).get('inspect');
  if (inspect) params.set('inspect', inspect);
  const query = params.toString();
  history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`);
}

function set(patch) {
  // The drawer shows a record of the brand in view, so a new brand closes it
  if (patch.brand !== undefined && patch.brand !== state.brand) ui.closeInspector(true);
  Object.assign(state, patch);
  writeUrl();
  render();
}

// -------------------------------------------------------------------------------------------------
// Small pieces

const pct0 = (ratio) => formatPercent(ratio, { decimals: 0 });
export const BUTTON = 'h-control px-3 rounded-md border border-border bg-surface flex items-center gap-2 whitespace-nowrap type-body-strong text-foreground hover:bg-surface-hover focus-visible:focus-ring';
export const SMALL_BUTTON = 'h-control-sm px-2 rounded-md border border-border bg-surface flex items-center gap-1.5 whitespace-nowrap type-body-strong text-foreground hover:bg-surface-hover focus-visible:focus-ring';
const HEADER = 'sticky top-0 h-row-header border-b border-border bg-surface-subtle px-3 align-middle font-normal text-left not-last:border-r not-last:border-r-border-subtle';
const CELL = 'border-b border-border-subtle px-3';
const PIN = 'sticky left-0 z-(--z-pinned-cell) bg-surface group-hover:bg-surface-hover group-data-[active=true]:bg-surface-selected';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateText = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;
/** What the data source has for the chosen platform: 'all', 'google', 'chat_gpt', or null (Gemini and AI Mode are not in it). */
const scope = () => dataOf(state.platform);
const market = () => MARKETS[scope() ?? 'none'];
/** The color of bars that count one platform's answers: the platform's own. All platforms uses the brand's. */
const scopeToken = () => PLATFORM_TOKEN[scope()] ?? 'chart-1';
// -------------------------------------------------------------------------------------------------
// Brands: your site, the competitors the project tracks, and sites added here by domain

const ADD_BRAND = '__add';
const BRAND_NOTE = { own: 'Your site', competitor: 'Competitor', added: 'Added' };
const brandList = () => [
  { domain: PROJECT_SITE, kind: 'own' },
  ...TRACKED.map((entry) => ({ domain: entry.domain, kind: 'competitor' })),
  ...added.map((domain) => ({ domain, kind: 'added' })),
];
/** The project's own site: the one Search Console and Bing report on, and the one with competitor counts. */
const isProject = () => state.brand === PROJECT_SITE;
/** Whether the brand in view has been read. One that has not shows what a read costs instead of numbers. */
const hasData = () => hasRead(state.brand);

/**
 * Words for the brand in view: the page says "you" and "your site" for the project's own site, and the domain for any
 * other brand, so a read of another site never claims to be yours.
 */
function self(text) {
  if (isProject() || typeof text !== 'string') return text;
  const brand = state.brand;
  return text
    .replace(/\bwhether or not you track them\b/g, 'whether or not they are tracked')
    .replace(/\bCited with you\b/g, `Cited with ${brand}`)
    .replace(/\b[Yy]our (pages|site|page)\b/g, (_, noun) => `${brand} ${noun === 'site' ? '' : noun}`.trim())
    .replace(/\byour\b/g, `${brand}'s`)
    .replace(/\byou\b/g, brand)
    .replace(/\bYou\b/g, brand);
}
/** A card whose words follow the brand in view. */
const card = (options) => cardFrame({ ...options, title: self(options.title), meta: self(options.meta) });


// -------------------------------------------------------------------------------------------------
// The overview card as the app's ChartFrame draws it: 16 px inside, then a 32 px head row with the title, the series
// legend, the view buttons (Patterns, Table, More actions) and the 24 px (i); the body follows 12 px below. What a card
// counts is behind the (i), never under the chart.

/** What each overview card counts, as the app words it (messages siteFootprint.overview.*). */
const FP_INFO = {
  'fp.trend': { what: () => `How many answers the sample recorded each month that cite ${SITE}.`, how: 'Months are noisy: the sample is not even from month to month, so read the direction over several months.' },
  'fp.pages': { what: () => 'The pages the answers cite most often.', how: 'One answer counts once for a page. Open the Pages tab for the full list.' },
  'fp.demand-months': { what: () => 'The modeled search volume behind the answers of each month.', how: 'The provider models it, and the two platforms model it differently, so each is drawn on its own scale and the two are never added.' },
  'fp.cited-mix': { what: () => 'The links in the sampled answers by whose page they lead to.', how: 'Every link of every sampled answer counts once. The same page cited in two answers counts twice.' },
  'fp.domains': { what: () => `The other sites AI cites in the answers that cite ${SITE}: the field the pages compete in.`, how: 'A site counts an answer once, however many of its pages the answer cites.' },
  'fp.sections': { what: () => `The parts of ${SITE}, by folder, whose pages the answers cite.`, how: 'A part counts an answer once, however many of its pages the answer cites. A page two or more folders deep belongs to its first two folders.' },
  'fp.bands': { what: () => 'How many answers fall in each band of modeled AI search volume.', how: 'The band is the volume of the prompt behind the answer. Each platform is counted on its own.' },
  'fp.fresh': { what: () => 'How many answers were last recorded in each month.', how: 'An answer is recorded again when the provider asks the prompt again. Months with none count 0.' },
  'fp.demand': { what: () => `The prompts behind the answers that cite ${SITE}, by modeled volume.`, how: 'Open the Prompts tab for every prompt and its answer.' },
  'fp.platform-mix': { what: () => 'How many of the answers each platform contributes to the sample.', how: 'Answers add up across platforms.' },
  'fp.coverage': { what: () => 'Which data set reports on which platform, and whether you track its prompts.', how: 'The footprint sample is the one this page reads. Search Console and Bing report on the pages of your site only.' },
};

/** The Patterns switch of a chart card: bars and lines with decals, as the app's toggle. */
function patternsToggle() {
  const button = el('button', 'size-control-sm shrink-0 rounded-md inline-flex items-center justify-center text-foreground-secondary hover:bg-surface-hover aria-pressed:bg-surface-selected aria-pressed:text-foreground');
  button.type = 'button';
  button.title = 'Patterns';
  button.setAttribute('aria-label', 'Patterns');
  button.setAttribute('aria-pressed', 'false');
  button.append(icon('grid-3x3', 'size-icon-sm'));
  button.addEventListener('click', () => button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true')));
  return button;
}

let fpCardSeed = 0;
/** `legend`: `[{ label, token, dashed }]`; `tools`: the Table switch; `chart`: adds Patterns (`patterns`) and More actions. */
export function fpCard({ key, title, meta, info, legend = [], tools = [], body, chart = false, patterns = false, selfWords = true }) {
  fpCardSeed += 1;
  const id = `fp-card-${fpCardSeed}`;
  const heading = selfWords ? self(title) : title;
  const section = el('section', 'relative min-w-0 bg-surface border border-border rounded-lg flex flex-col gap-3 p-4');
  section.dataset.card = key;
  section.setAttribute('aria-labelledby', id);
  const head = el('div', 'flex items-start gap-2');
  const left = el('div', 'flex min-h-8 min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2');
  const titleBox = el('div', 'flex min-w-0 shrink grow basis-56 flex-col');
  const h2 = el('h2', 'type-section-title min-w-0 wrap-anywhere', heading);
  h2.id = id;
  titleBox.append(h2);
  if (meta) titleBox.append(el('p', 'type-meta', selfWords ? self(meta) : meta));
  left.append(titleBox);
  if (legend.length > 0) {
    const list = el('ul', 'flex flex-wrap items-center gap-3');
    legend.forEach((entry) => {
      const item = el('li', 'inline-flex items-center gap-2 type-meta');
      const swatch = el('span', `h-0 w-4 border-t-2 ${entry.dashed ? 'border-dashed' : 'border-solid'}`);
      swatch.style.borderColor = `var(--${entry.token})`;
      swatch.setAttribute('aria-hidden', 'true');
      item.append(swatch, el('span', '', entry.label));
      list.append(item);
    });
    left.append(list);
  }
  const views = el('div', 'flex items-center gap-1');
  if (chart && patterns) views.append(patternsToggle());
  views.append(...tools);
  if (chart && tools.length > 0) views.append(moreActions(heading));
  if (views.children.length > 0) left.append(views);
  const about = infoButton(heading, info ?? { what: self(FP_INFO[key].what()), how: FP_INFO[key].how });
  about.classList.replace('self-center', 'self-start');
  head.append(left, about);
  const content = el('div', 'flex min-h-0 flex-1 flex-col');
  content.append(...(Array.isArray(body) ? body : [body]));
  section.append(head, content);
  return section;
}

/** Modeled demand is never added across platforms, so a row of All platforms has none. */
const volumeText = (value) => (value === null ? 'Not known' : formatInteger(value));
const dot = (token) => {
  const mark = el('span', 'size-2 shrink-0 rounded-full');
  mark.style.background = `var(--${token})`;
  mark.setAttribute('aria-hidden', 'true');
  return mark;
};
const OWNER_TEXT = { own: 'You', competitor: 'Competitor', third: 'Third-party' };
const OWNER_TOKEN = { own: 'chart-1', competitor: 'chart-2', third: 'chart-3' };
function ownerLabel(owner) {
  const wrap = el('span', 'inline-flex items-center gap-2 min-w-0');
  wrap.append(dot(OWNER_TOKEN[owner]), el('span', 'truncate', owner === 'own' ? self('You') : OWNER_TEXT[owner]));
  return wrap;
}

/** The marks of the platforms that have no entry in the shared engine logos. */
export function engineMark(name) {
  const files = { Perplexity: 'perplexity', Copilot: 'copilot', Gemini: 'gemini', ChatGPT: 'chatgpt', 'AI Mode': 'google', 'AI Overview': 'google' };
  const img = document.createElement('img');
  img.src = `./vendor/logos/${files[name]}.svg`;
  img.alt = '';
  img.width = 16;
  img.height = 16;
  img.className = `size-icon shrink-0${files[name] === 'chatgpt' ? ' dark:invert' : ''}`;
  return img;
}

const INFO = {
  answers: { what: 'How many AI answers in the sample cite a page of your site.', how: 'The data source keeps a large sample of real prompts and the answers AI gave. One answer that cites your site counts once, however many of your pages it cites.' },
  volume: { what: 'The modeled search demand behind those answers. It is an estimate, not a count of people.', how: 'For Google AI Overview it comes from Google search volume for the prompt. For ChatGPT it is modeled from People Also Ask data. The two are not comparable.' },
  pages: { what: 'How many different pages of your site those answers cite.', how: 'Distinct URLs on your domain in the sources of the answers. A link that jumps to a text fragment counts as its page.' },
  top: { what: 'The share of those answers that cite one of your two most cited pages.', how: 'Answers citing either page, divided by all answers that cite you. A high share means the footprint depends on two pages.' },
  domains: { what: 'How many other domains AI cites in the same answers: the field your pages compete in.', how: 'Distinct domains in the sources of the answers that cite you, your own excluded.' },
  recent: { what: 'How many of those answers the sample saw again in the last 30 days.', how: 'Answers whose latest recording falls in the 30 days before the read. An answer is recorded again when the data source asks the prompt again.' },
};

// -------------------------------------------------------------------------------------------------
// Header: the brand, the market and the Platform filter on the left, the sample note on the right; Export is in the top bar

const title = el('h1', 'sr-only', 'Site footprint');
// Platform is a filter of the Keywords bar; Export is an icon button of the top bar
const platformFilter = filterBar({
  fields: [{ id: 'platform', label: 'Platform', options: platformOptions.filter((option) => option.id !== 'all') }],
  get: () => (state.platform === 'all' ? undefined : state.platform),
  set: (id, value) => set({ platform: value ?? 'all', pageSort: { key: 'answers', dir: 'desc' } }),
  clear: () => set({ platform: 'all', pageSort: { key: 'answers', dir: 'desc' } }),
});
// The market is fixed by the data source, so it is a label with its reason, not a control that would offer places with no data
const marketChip = el('div', 'md:hidden h-control px-3 rounded-md border border-border-subtle bg-surface-subtle flex items-center gap-2 whitespace-nowrap type-body text-foreground-secondary outline-none focus-visible:focus-ring');
marketChip.tabIndex = 0;
const sourceText = el('p', 'type-meta text-foreground-secondary num whitespace-nowrap');
const refreshButton = el('button', BUTTON);
refreshButton.type = 'button';
refreshButton.append(icon('refresh-cw', 'size-icon-sm'), el('span', '', 'Refresh now'));
refreshButton.addEventListener('click', () => ui.toast({ title: 'A read costs up to $1.90', description: 'The read is built in the app.', tone: 'info' }));
const exportButton = actionButton({ iconName: 'download', label: 'Export', items: [{ label: 'Excel workbook', iconName: 'file-chart-column', run: () => ui.toast({ title: 'The Excel workbook is not in this preview', description: 'The export is built in the app.', tone: 'info' }) }, { label: 'CSV, table only', iconName: 'file-text', run: () => ui.toast({ title: 'The CSV export is not in this preview', description: 'The export is built in the app.', tone: 'info' }) }] });
const topBar = topBarGroup(exportButton);
const toolbarRight = el('div', 'flex items-center gap-x-3 min-w-0 xl:ml-auto');
toolbarRight.append(sourceText, refreshButton);
const scopeBar = el('div', 'grid grid-cols-1 gap-2 w-full sm:w-auto sm:flex sm:flex-wrap sm:items-center');
scopeBar.setAttribute('role', 'group');
scopeBar.setAttribute('aria-label', 'Scope');
scopeBar.append(marketChip);
let brandSelect = null;

/** Draws the brand list again after a brand is added or removed. */
function rebuildBrandSelect() {
  const list = brandList();
  const next = createSelect({
    name: 'Brand',
    options: [...list.map((entry) => ({ id: entry.domain, label: entry.domain, note: BRAND_NOTE[entry.kind] })), { id: ADD_BRAND, label: 'Add a brand by domain...' }],
    get: () => state.brand,
    set: (id) => (id === ADD_BRAND ? addBrand() : set({ brand: id, owner: 'own', search: '', pageSort: { key: 'answers', dir: 'desc' } })),
    searchable: list.length > 6,
    width: 'min-w-64',
    triggerWidth: 'sm:w-56',
  });
  if (brandSelect) {
    brandSelect.panel.remove();
    brandSelect.trigger.replaceWith(next.trigger);
  } else scopeBar.prepend(next.trigger);
  brandSelect = next;
}

function addBrand() {
  const taken = new Map(brandList().map((entry) => [entry.domain, entry.kind === 'own' ? 'This is your site.' : 'This brand is already in the list.']));
  openAddBrandDialog({
    taken,
    count: added.length,
    onAdded: (domain) => {
      added = [...added, domain];
      saveAdded(added);
      rebuildBrandSelect();
      set({ brand: domain });
    },
  });
}

function dropBrand(domain) {
  added = added.filter((entry) => entry !== domain);
  saveAdded(added);
  rebuildBrandSelect();
  set({ brand: PROJECT_SITE });
}
rebuildBrandSelect();
const toolbar = el('section', 'flex flex-wrap items-center gap-x-4 gap-y-2');
toolbar.setAttribute('aria-label', 'Scope');
toolbar.append(title, scopeBar, platformFilter.node, toolbarRight);

function renderMarket() {
  const current = market();
  const place = [current.location, current.language].filter(Boolean).join(', ');
  marketChip.replaceChildren(icon('map-pin', 'size-icon-sm shrink-0 text-foreground-tertiary'), el('span', '', place));
  marketChip.dataset.tip = current.responses > 0 ? `${current.why} The sample holds ${formatInteger(current.responses)} answers for ${scope() === 'all' ? 'these markets' : 'this market'}.` : current.why;
  marketChip.setAttribute('aria-label', `Market: ${place}. ${current.why}`);
  // From md up the market sits in the top bar (page-market.js); the First-party tab has none
  if (state.tab === 'first-party') hideTopbarMarket();
  else showTopbarMarket({ place, tip: marketChip.dataset.tip });
}

// -------------------------------------------------------------------------------------------------
// MetricStrip: six measures, each with its definition one hover away

const strip = el('dl', 'grid grid-cols-2 @xl:grid-cols-3 @5xl:grid-cols-6 gap-px overflow-hidden rounded-lg border border-border bg-border-subtle');
const stripGroup = el('div', '@container');
stripGroup.setAttribute('role', 'group');
stripGroup.setAttribute('aria-label', 'Footprint measures');
stripGroup.append(strip);

function stripItem({ key, label, value, context, tip }) {
  const item = el('div', 'flex h-control min-w-0 items-center gap-2 bg-surface px-3');
  const dt = el('dt', 'min-w-0 flex-1 truncate type-meta text-foreground-secondary', self(label));
  const dd = el('dd', 'flex shrink-0 items-center gap-1.5 rounded-sm outline-none focus-visible:focus-ring-inset');
  dd.append(el('span', `num type-body-strong ${value === 'Not known' ? 'text-foreground-tertiary' : 'text-foreground'}`, value));
  const hint = self([INFO[key].what, context && `${context.charAt(0).toUpperCase()}${context.slice(1)}.`, tip, INFO[key].how].filter(Boolean).join(' '));
  dd.tabIndex = 0;
  dd.dataset.tip = hint;
  dd.setAttribute('aria-label', `${self(label)}: ${value}. ${hint}`);
  item.dataset.tip = hint;
  item.append(dt, dd);
  return item;
}

function renderStrip(data) {
  const here = market();
  const none = scope() === null || !hasData();
  const all = scope() === 'all';
  const na = 'Not known';
  const bySource = (values, format) => PLATFORM_IDS.map((id) => `${MARKETS[id].engine} ${format(values[id])}`).join(', ');
  strip.replaceChildren(
    stripItem({
      key: 'answers',
      label: 'Answers citing you',
      value: none ? na : formatInteger(data.answers),
      context: none ? undefined : all ? bySource(data.answersBy, formatInteger) : `in the ${here.label} sample for ${here.location}`,
      tip: none ? undefined : all ? undefined : `The sample holds ${formatInteger(here.responses)} answers for this market.`,
    }),
    stripItem({
      key: 'volume',
      label: 'AI search volume',
      value: none ? na : all ? PLATFORM_IDS.map((id) => formatCompact(data.volumeBy[id])).join(' · ') : formatInteger(data.volume),
      context: none ? undefined : all ? `modeled, ${bySource(data.volumeBy, formatInteger)}. The two are never added` : 'modeled, summed over those answers',
    }),
    stripItem({ key: 'pages', label: 'Cited pages', value: none ? na : formatInteger(data.pages), context: none ? undefined : all ? `distinct pages of ${SITE} across both platforms` : `pages of ${SITE}` }),
    stripItem({ key: 'top', label: 'Top two pages', value: data.topShare === null || none ? na : pct0(data.topShare), context: !none && data.topPages.length === 2 ? `${data.topPages[0].path} and ${data.topPages[1].path}` : undefined }),
    stripItem({ key: 'domains', label: 'Other cited domains', value: none ? na : formatInteger(data.domains), context: none ? undefined : 'in the same answers' }),
    stripItem({ key: 'recent', label: 'Seen in 30 days', value: none ? na : formatInteger(data.recent), context: none ? undefined : `of ${plural(data.answers, 'answer')}` }),
  );
}

// -------------------------------------------------------------------------------------------------
// Tabs, in the route

// As the app: the hairline is the wrapper's, the bar keeps a pixel under the underline
const tabsWrap = el('div', 'border-b border-border-subtle');
const tabs = el('div', APP_TAB_BAR.replace('border-b border-border', 'pb-px'));
tabsWrap.append(tabs);
tabs.setAttribute('role', 'tablist');
tabs.setAttribute('aria-label', 'Site footprint views');
const tabLinks = Object.fromEntries(TABS.map((tab, index) => [tab.id, Object.assign(el('a', ''), { href: index === 0 ? '#/footprint' : `#/footprint/${tab.id}` })]));
tabs.append(...Object.values(tabLinks));

function renderTabs() {
  TABS.forEach((tab) => {
    const on = state.tab === tab.id;
    const link = tabLinks[tab.id];
    link.className = appTabClass(on);
    link.setAttribute('role', 'tab');
    link.setAttribute('aria-selected', String(on));
    link.textContent = tab.label;
  });
}

const body = el('div', 'flex flex-col gap-3');
view.replaceChildren(toolbar, stripGroup, tabsWrap, body);

// -------------------------------------------------------------------------------------------------
// Tables: one builder for every record list of the page

/** A sortable column header. */
function sortHeader(label, key, sort, onSort, { tip, className = '' } = {}) {
  const th = el('th', `${HEADER} ${className.includes('left-0') ? 'z-(--z-sticky)' : 'z-(--z-table-header)'} ${className}`);
  th.scope = 'col';
  const active = sort.key === key;
  th.setAttribute('aria-sort', active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
  if (tip) th.dataset.tip = tip;
  const button = el('button', 'flex min-w-0 items-center gap-1 rounded-sm focus-visible:focus-ring');
  button.type = 'button';
  button.append(el('span', `truncate type-table-header${active ? ' text-foreground' : ''}`, label));
  if (active) button.append(icon(sort.dir === 'asc' ? 'arrow-up-narrow-wide' : 'arrow-down-wide-narrow', 'size-icon-sm shrink-0 text-foreground'));
  button.addEventListener('click', () => onSort({ key, dir: active && sort.dir === 'desc' ? 'asc' : 'desc' }));
  th.append(button);
  return th;
}

function plainHeader(label, { tip, className = '' } = {}) {
  const th = el('th', `${HEADER} z-(--z-table-header) ${className}`);
  th.scope = 'col';
  if (tip) th.dataset.tip = tip;
  th.append(el('span', 'truncate type-table-header', label));
  return th;
}

export const sorted = (rows, sort, value) =>
  [...rows].sort((a, b) => {
    const [x, y] = [value(a, sort.key), value(b, sort.key)];
    const order = typeof x === 'string' ? x.localeCompare(y) : x - y;
    return sort.dir === 'asc' ? order : -order;
  });

/**
 * `columns`: `{ key, label, width, tip, sortable, className, cell(row) }`; the first is the pinned column and a width of
 * `null` is the one flexible column. `open(row, opener)` makes the rows open a drawer.
 */
export function buildTable({ columns, rows, sort, onSort, open, openLabel, compact = false }) {
  const table = el('table', 'table-fixed border-separate border-spacing-0 type-table');
  table.dataset.selectable = '';
  table.style.width = '100%';
  table.style.minWidth = `${columns.reduce((sum, column) => sum + (column.width ?? 220), 0)}px`;
  const colgroup = el('colgroup');
  columns.forEach((column) => {
    const col = el('col');
    if (column.width !== null) col.style.width = `${column.width}px`;
    colgroup.append(col);
  });
  const headRow = el('tr');
  columns.forEach((column, index) => {
    const className = `${index === 0 ? 'left-0' : ''} ${column.className ?? ''}`;
    headRow.append(column.sortable ? sortHeader(self(column.label), column.key, sort, onSort, { tip: self(column.tip), className }) : plainHeader(self(column.label), { tip: self(column.tip), className }));
  });
  const thead = el('thead');
  thead.append(headRow);
  const tbody = el('tbody');
  rows.forEach((row) => {
    const tr = el('tr', `group ${compact ? 'h-row-compact' : 'h-row'} bg-surface hover:bg-surface-hover data-[active=true]:bg-surface-selected${open ? ' cursor-pointer' : ''}`);
    tr.dataset.id = row.id;
    columns.forEach((column, index) => {
      const td = el('td', `${CELL} ${index === 0 ? PIN : ''} ${column.cellClass ?? ''}`);
      const content = column.cell(row);
      if (index === 0 && open) {
        const button = el('button', 'min-w-0 max-w-full text-left rounded-sm outline-none focus-visible:focus-ring flex items-center gap-2');
        button.type = 'button';
        button.setAttribute('aria-label', `Open ${openLabel(row)}`);
        button.append(content);
        td.append(button);
      } else td.append(content);
      tr.append(td);
    });
    if (open) tr.addEventListener('click', () => open(row, tr));
    tbody.append(tr);
  });
  table.append(colgroup, thead, tbody);
  return table;
}

/** A table panel: a bar with the filters, the table (scrolls inside), and a footer with the count. */
function tablePanel({ barLeft, searchLabel, table, footer, empty }) {
  const panel = el('section', 'flex min-h-96 flex-col overflow-hidden rounded-lg border border-border bg-surface');
  const bar = el('div', 'flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-subtle px-3 py-2');
  const searchWrap = el('div', 'flex h-control-sm w-64 max-w-full min-w-0 items-center gap-2 rounded-md border border-border bg-surface px-2 has-[input:focus-visible]:focus-ring');
  const search = el('input', 'h-full min-w-0 flex-1 bg-transparent type-input-touch text-foreground outline-none placeholder:text-foreground-tertiary md:type-body');
  search.type = 'search';
  search.maxLength = 200;
  search.value = state.search;
  search.placeholder = searchLabel;
  search.setAttribute('aria-label', searchLabel);
  search.addEventListener('input', () => {
    state.search = search.value.trim();
    writeUrl();
    renderTab(true);
    // The table draws again, so the field keeps the focus and the caret
    const next = ui.$('input[type="search"]', body);
    next?.focus();
    next?.setSelectionRange(next.value.length, next.value.length);
  });
  searchWrap.append(icon('search', 'size-icon shrink-0 text-foreground-tertiary'), search);
  bar.append(...(barLeft ? [barLeft] : []), searchWrap);
  // The app's table grows with the page; only a wide table scrolls sideways
  const scroller = el('div', 'relative isolate min-h-0 flex-1 overflow-x-auto');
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
  const foot = el('div', 'flex h-12 shrink-0 items-center gap-3 border-t border-border-subtle px-3');
  foot.append(el('span', 'type-meta num', self(footer)), el('span', 'ml-auto type-meta whitespace-nowrap', `Sample from DataForSEO, read ${FETCHED}`));
  panel.append(bar, scroller, foot);
  return panel;
}

/** The marks of the platforms in a list of platform ids. */
function platformMarks(ids) {
  const wrap = el('span', 'inline-flex items-center gap-1.5');
  wrap.setAttribute('aria-label', ids.map((id) => MARKETS[id].label).join(', '));
  ids.forEach((id) => {
    const mark = engineMark(MARKETS[id].engine);
    mark.dataset.tip = MARKETS[id].label;
    wrap.append(mark);
  });
  return wrap;
}

const BAR_COLORS = ['chart-1', 'chart-3', 'chart-2', 'chart-4', 'chart-6', 'chart-5'];

const matches = (text) => state.search === '' || text.toLowerCase().includes(state.search.toLowerCase());

// -------------------------------------------------------------------------------------------------
// Overview

/** A compact table inside a card (Compact rows, 12 section 6). */
export function miniTable(heads, rows) {
  const table = el('table', 'w-full table-fixed type-table');
  const head = el('thead');
  const headRow = el('tr', 'border-t border-border-subtle bg-surface-subtle h-row-compact');
  heads.forEach(({ label, className = '' }) => {
    const th = el('th', `px-2 first:pl-4 last:pr-4 text-left font-normal type-label whitespace-nowrap ${className}`, label);
    th.scope = 'col';
    headRow.append(th);
  });
  head.append(headRow);
  const tbody = el('tbody');
  tbody.append(...rows);
  table.append(head, tbody);
  return table;
}

/** A table inside an overview card, as the app draws it: its own 1 px frame, a 40 px head row. */
function framedTable(table) {
  const head = table.querySelector('thead tr');
  head.classList.remove('border-t', 'h-row-compact');
  head.classList.add('h-10');
  const box = el('div', 'overflow-x-auto rounded-lg border border-border');
  box.append(table);
  return box;
}

/** Charts are mounted once their card is in the page, so ECharts measures a host that has a size. */
const mounts = [];

/**
 * Draws a chart once its host is in the page, so ECharts measures a host that has a size. Returns the function that
 * removes it, which `chartWithTable` calls when the card switches to its table.
 */
function lateChart(host, build, options) {
  let dispose = null;
  const start = () => {
    dispose = mountChart(host, build, options);
  };
  if (host.isConnected) start();
  else mounts.push(start);
  return () => dispose?.();
}

const monthLabels = (rows) => rows.map((row) => `${row.short} ${String(row.year).slice(2)}`);

/** The numbers of a chart as a table: the Table view of its card. `rows` are arrays of cell text, the first cell names the row. */
function numbersTable(head, rows) {
  const table = el('table', 'w-full type-table');
  const headRow = el('tr', 'h-row-compact');
  head.forEach((label, index) => {
    const th = el('th', `font-normal type-label ${index === 0 ? 'text-left' : 'text-right pl-2'}`, label);
    th.scope = 'col';
    headRow.append(th);
  });
  const thead = el('thead');
  thead.append(headRow);
  const tbody = el('tbody');
  rows.forEach((cells) => {
    const tr = el('tr', 'h-row-compact border-t border-border-subtle');
    cells.forEach((cell, index) => {
      const node = el(index === 0 ? 'th' : 'td', index === 0 ? 'text-left font-normal text-foreground-secondary' : 'text-right num text-foreground pl-2', cell);
      if (index === 0) node.scope = 'row';
      tr.append(node);
    });
    tbody.append(tr);
  });
  table.append(thead, tbody);
  return table;
}

/** A line of swatches that names the colors of a chart. `dashed` marks the series that is drawn as a reference. */
function trendCard() {
  const picked = seriesOf(scope());
  const history = Object.fromEntries(PLATFORM_IDS.map((id) => [id, monthly(id)]));
  const labels = monthLabels(history.google);
  const ceiling = Math.max(...PLATFORM_IDS.flatMap((id) => history[id].map((month) => month.answers)));
  const top = Math.ceil((ceiling + 1) / 10) * 10;
  // The chosen platforms are drawn in full; a platform that is not chosen stays as a dashed reference
  const lines = PLATFORM_IDS.map((id) => ({ name: MARKETS[id].label, token: PLATFORM_TOKEN[id], values: history[id].map((month) => month.answers), dashed: !picked.includes(id), width: 1.5 }));
  const view = chartWithTable({
    drawChart: (host) => {
      const chart = chartHost(180, `Answers citing you per month, ${labels[0]} to ${labels.at(-1)}. ${PLATFORM_IDS.map((id) => `${MARKETS[id].label}: ${history[id].map((month) => month.answers).join(', ')}`).join('. ')}.`);
      chart.dataset.chart = 'footprint-trend';
      host.append(chart);
      return lateChart(chart, () => richLineOption({ labels, lines, min: 0, max: top, format: (value) => String(value), tooltipFormat: (value) => (value === null ? 'Not known' : `${formatInteger(value)} answers`) }));
    },
    drawTable: (host) => host.append(numbersTable(['Month', ...PLATFORM_IDS.map((id) => MARKETS[id].label)], history.google.map((month, at) => [month.label, ...PLATFORM_IDS.map((id) => formatInteger(history[id][at].answers))]))),
  });
  return fpCard({ key: 'fp.trend', title: 'Answers citing you by month', legend: lines.map((line) => ({ label: line.dashed ? `${line.name}, ${MARKETS[PLATFORM_IDS[lines.indexOf(line)]].location}` : line.name, token: line.token, dashed: line.dashed })), tools: [view.toggle], chart: true, patterns: true, body: [view.body] });
}

/** Modeled demand of the answers recorded each month: one chart per platform, because their modeled demand is not on one scale. */
function demandMonthsCard() {
  const ids = seriesOf(scope());
  const view = chartWithTable({
    drawChart: (host) => {
      const grid = el('div', ids.length > 1 ? 'grid grid-cols-1 @lg:grid-cols-2 gap-4' : 'flex flex-col');
      const parts = ids.map((id) => {
        const months = monthly(id);
        const part = el('div', 'flex min-w-0 flex-col gap-1');
        if (ids.length > 1) {
          const head = el('span', 'inline-flex items-center gap-2 type-body-strong text-foreground');
          head.append(engineMark(MARKETS[id].engine), MARKETS[id].label);
          part.append(head);
        }
        const chart = chartHost(180, `Modeled AI search volume of the answers recorded each month, ${MARKETS[id].label}: ${months.map((month) => month.volume).join(', ')}`);
        part.append(chart);
        grid.append(part);
        return { id, months, chart };
      });
      host.append(grid);
      const stops = parts.map(({ id, months, chart }) =>
        lateChart(chart, () => columnsOption({ labels: monthLabels(months), series: [{ name: MARKETS[id].label, token: PLATFORM_TOKEN[id], values: months.map((month) => month.volume) }], unit: 'modeled searches', format: formatCompact })),
      );
      return () => stops.forEach((stop) => stop());
    },
    drawTable: (host) => host.append(numbersTable(['Month', ...ids.map((id) => MARKETS[id].label)], monthly(ids[0]).map((month, at) => [month.label, ...ids.map((id) => formatInteger(monthly(id)[at].volume))]))),
  });
  return fpCard({ key: 'fp.demand-months', title: 'AI search volume by month', tools: [view.toggle], chart: true, body: [view.body] });
}

const OWNER_SEGMENTS = [
  { label: 'You', token: OWNER_TOKEN.own },
  { label: 'Tracked competitors', token: OWNER_TOKEN.competitor },
  { label: 'Everyone else', token: OWNER_TOKEN.third },
];

/** Whose pages the answers that cite you link to: yours, a tracked competitor's, or anyone else's. */
function citedMixCard() {
  const rows = seriesOf(scope()).map((id) => {
    const mix = sourceMix(id);
    return { label: MARKETS[id].label, shares: mix.shares, counts: mix.counts, center: mix.shares === null ? 'Not known' : pct0(mix.shares[0]) };
  });
  const height = rows.length > 1 ? 196 : 180;
  const host = chartHost(height, `Whose pages the answers cite: ${rows.map((row) => `${row.label}, yours ${row.center}`).join('; ')}`);
  lateChart(host, () => ringsOption({ rows, segments: OWNER_SEGMENTS, width: host.clientWidth, height, names: rows.length > 1, unit: 'links' }), { redrawOnResize: true });
  const body = el('div', 'flex flex-col gap-2');
  body.append(host, ringTable({ rows, segments: OWNER_SEGMENTS }));
  return fpCard({ key: 'fp.cited-mix', title: 'Whose pages these answers cite', body });
}

const PLATFORM_SEGMENTS = PLATFORM_IDS.map((id) => ({ label: MARKETS[id].label, token: PLATFORM_TOKEN[id] }));

/** All platforms only: how the answers split between the two platforms. */
function platformMixCard(data) {
  const counts = PLATFORM_IDS.map((id) => data.answersBy[id]);
  const total = counts.reduce((sum, count) => sum + count, 0);
  const rows = [{ label: 'Answers citing you', shares: total === 0 ? null : counts.map((count) => count / total), counts, center: formatInteger(total) }];
  const host = chartHost(180, `Answers citing you by platform: ${PLATFORM_IDS.map((id, at) => `${MARKETS[id].label} ${counts[at]}`).join(', ')}`);
  lateChart(host, () => ringsOption({ rows, segments: PLATFORM_SEGMENTS, width: host.clientWidth, height: 180, names: false, unit: 'answers' }), { redrawOnResize: true });
  const body = el('div', 'flex flex-col gap-2');
  const mixTable = ringTable({ rows, segments: PLATFORM_SEGMENTS });
  // One ring, so the table needs no head: the app keeps it for screen readers only
  mixTable.querySelector('thead')?.classList.add('sr-only');
  body.append(host, mixTable);
  return fpCard({ key: 'fp.platform-mix', title: 'Answers by platform', body });
}

/** The parts of the site (folders, or a subdomain) whose pages answers cite. An answer counts in each part it cites. */
function sectionsCard(data) {
  const parts = sections(scope()).slice(0, 7);
  const rows = parts.map((part) => ({
    label: part.label,
    value: part.answers,
    barToken: scopeToken(),
    note: pct0(part.answers / data.answers),
    meta: plural(part.pages, 'page'),
    tip: `${part.label}: ${plural(part.pages, 'page')} cited in ${plural(part.answers, 'answer')}. An answer that cites pages in two parts counts in both.`,
  }));
  return fpCard({ key: 'fp.sections', title: 'Parts of your site that AI cites', body: rankList(rows, { max: Math.max(...rows.map((row) => row.value), 1), token: scopeToken(), app: true }) });
}

/** Answers by how much modeled demand their prompt has. */
function bandsCard() {
  const bands = demandBands(scope());
  const series = bands.map(({ id, counts }) => ({ name: MARKETS[id].label, token: PLATFORM_TOKEN[id], values: counts }));
  const labels = DEMAND_BANDS.map((band) => band.label);
  const view = chartWithTable({
    drawChart: (host) => {
      const chart = chartHost(180, `Answers citing you by modeled demand of the prompt: ${series.map((entry) => `${entry.name} ${entry.values.map((value, at) => `${labels[at]} ${value}`).join(', ')}`).join('; ')}`);
      host.append(chart);
      return lateChart(chart, () => columnsOption({ labels, series, unit: 'answers', wrapLabels: true }));
    },
    drawTable: (host) => host.append(numbersTable(['Modeled demand', ...series.map((entry) => entry.name)], labels.map((label, at) => [label, ...series.map((entry) => formatInteger(entry.values[at]))]))),
  });
  return fpCard({ key: 'fp.bands', title: 'Answers by AI search volume', legend: series.length > 1 ? series.map((entry) => ({ label: entry.name, token: entry.token })) : [], tools: [view.toggle], chart: true, patterns: true, body: [view.body] });
}

/** When the sample last recorded the answers: an old date means the sample has not asked that prompt again. */
function freshnessCard() {
  const months = lastSeenMonths(scope());
  const ids = seriesOf(scope());
  const labels = months.map((month) => month.label);
  const series = ids.map((id, at) => ({ name: MARKETS[id].label, token: PLATFORM_TOKEN[id], values: months.map((month) => month.series[at].answers) }));
  const view = chartWithTable({
    drawChart: (host) => {
      const chart = chartHost(180, `Answers citing you by the month the sample last recorded them: ${series.map((entry) => `${entry.name} ${entry.values.join(', ')}`).join('; ')}`);
      host.append(chart);
      return lateChart(chart, () => columnsOption({ labels, series, stacked: true, unit: 'answers' }));
    },
    drawTable: (host) => host.append(numbersTable(['Last recorded', ...series.map((entry) => entry.name)], months.map((month, at) => [month.label, ...series.map((entry) => formatInteger(entry.values[at]))]))),
  });
  return fpCard({ key: 'fp.fresh', title: 'When the sample last saw these answers', legend: series.length > 1 ? series.map((entry) => ({ label: entry.name, token: entry.token })) : [], tools: [view.toggle], chart: true, patterns: true, body: [view.body] });
}

function openRow(kind, id, opener) {
  ui.openInspector(id, opener, kind);
}

/** The app's BarList: a 160 px label, the bar, then the figure and its share; a row may carry a second line. */
function appRankList(rows, top, token) {
  const list = el('ul', '@container flex flex-col');
  rows.forEach((row) => {
    const item = el('li', 'flex min-h-10 flex-col justify-center');
    const line = el('div', 'flex flex-col gap-1 py-1 @md:flex-row @md:flex-wrap @md:items-center @md:gap-x-2');
    const figureText = row.note ? `${formatInteger(row.value)} · ${row.note}` : formatInteger(row.value);
    // Under 448 px of card the figure sits beside the label and the bar takes the line below
    const head = el('div', 'flex min-w-0 items-center gap-2 @md:w-40 @md:shrink-0');
    const label = row.onClick ? el('button', 'min-w-0 flex-1 truncate text-left type-body-strong text-foreground rounded-sm hover:underline focus-visible:focus-ring', row.label) : el('span', 'min-w-0 flex-1 truncate type-body-strong text-foreground', row.label);
    if (row.onClick) {
      label.type = 'button';
      label.addEventListener('click', () => row.onClick(label));
    }
    label.dataset.tip = row.tip ?? row.label;
    head.append(label, el('span', 'shrink-0 type-label num @md:hidden', figureText));
    const zone = el('div', 'flex min-w-0 items-center gap-2 @md:flex-1');
    const barBox = el('div', 'min-w-0 flex-1');
    const bar = el('div', 'bar-column');
    bar.setAttribute('aria-hidden', 'true');
    bar.style.width = `${Math.max(1, Math.round((row.value / top) * 100))}%`;
    bar.style.minWidth = '14px';
    bar.style.setProperty('--bar-color', `var(--${row.barToken ?? token})`);
    barBox.append(bar);
    zone.append(barBox, el('div', 'hidden w-28 shrink-0 text-right type-label num whitespace-nowrap @md:block', figureText));
    line.append(head, zone);
    item.append(line);
    if (row.meta) item.append(el('div', 'pt-px pb-1 type-meta text-foreground-tertiary', row.meta));
    list.append(item);
  });
  return list;
}

/**
 * A ranked list of long labels (page paths, domains): the label takes the rest of the row and truncates, the bar and the
 * figure keep their width. barList gives the label its full length, which squeezes the bar in a narrow card.
 */
export function rankList(rows, { max, token = 'chart-1', app = false } = {}) {
  const top = max ?? Math.max(...rows.map((row) => row.value), 1);
  if (app) return appRankList(rows, top, token);
  const table = el('table', 'w-full table-fixed');
  const tbody = el('tbody');
  rows.forEach((row) => {
    const tr = el('tr', 'h-10');
    const name = el('td', 'pr-3 min-w-0');
    const label = row.onClick ? el('button', 'block max-w-full truncate text-left type-body text-foreground rounded-sm hover:underline focus-visible:focus-ring', row.label) : el('span', 'block truncate type-body text-foreground-secondary', row.label);
    if (row.onClick) {
      label.type = 'button';
      label.addEventListener('click', () => row.onClick(label));
    }
    label.dataset.tip = row.tip ?? row.label;
    name.append(label);
    const barCell = el('td', 'w-24 pr-2');
    const bar = el('div', 'bar-column');
    bar.setAttribute('aria-hidden', 'true');
    bar.style.width = `${Math.max(1, Math.round((row.value / top) * 100))}%`;
    bar.style.minWidth = '14px';
    bar.style.setProperty('--bar-color', `var(--${row.barToken ?? token})`);
    barCell.append(bar);
    const value = el('td', 'w-20 text-right type-label num whitespace-nowrap');
    value.append(el('span', '', formatInteger(row.value)));
    if (row.note) value.append(el('span', 'ml-1.5 type-meta', row.note));
    tr.append(name, barCell, value);
    tbody.append(tr);
  });
  table.append(tbody);
  return table;
}

function pagesCard(data) {
  const pages = ownPages(scope()).slice(0, 6);
  const rows = pages.map((page) => ({
    label: page.path,
    value: page.answers,
    barToken: scopeToken(),
    note: pct0(page.answers / data.answers),
    tip: `${page.path}: cited in ${plural(page.answers, 'answer')}, ${pct0(page.answers / data.answers)} of the answers that cite you`,
    onClick: (opener) => openRow('fp-page', page.id, opener),
  }));
  const max = Math.max(...rows.map((row) => row.value), 1);
  const open = el('button', 'type-body text-link hover:underline mt-2 self-start', `All ${plural(data.pages, 'page')}`);
  open.type = 'button';
  open.addEventListener('click', () => (location.hash = '#/footprint/pages'));
  return fpCard({ key: 'fp.pages', title: 'Your pages AI cites most', body: [rankList(rows, { max, token: scopeToken(), app: true }), open] });
}

function domainsCard(data) {
  const domains = coDomains(scope()).filter((entry) => entry.owner !== 'own');
  const top = domains.slice(0, 8);
  const rows = top.map((entry) => ({
    label: entry.domain,
    value: entry.answers,
    barToken: OWNER_TOKEN[entry.owner],
    note: pct0(entry.answers / data.answers),
    tip: `${entry.domain} is cited in ${plural(entry.answers, 'answer')} that also cite you`,
  }));
  const open = el('button', 'type-body text-link hover:underline mt-2 self-start', `All ${formatInteger(domains.length)} domains`);
  open.type = 'button';
  open.addEventListener('click', () => (location.hash = '#/footprint/competition'));
  return fpCard({ key: 'fp.domains', title: 'Cited in the same answers', body: [rankList(rows, { app: true }), open] });
}

function coverageCard() {
  const cell = (text) => {
    const td = el('td', 'px-2 min-w-0');
    td.append(text ? el('span', 'block truncate text-foreground', text) : el('span', 'text-foreground-tertiary', 'None'));
    if (text) td.dataset.tip = text;
    return td;
  };
  const rows = COVERAGE.map((entry) => {
    const tr = el('tr', 'h-row-compact border-t border-border-subtle');
    const name = el('td', 'pl-4 pr-2');
    const label = el('span', 'inline-flex items-center gap-2 min-w-0');
    label.append(engineMark(entry.engine), el('span', 'truncate text-foreground', entry.engine));
    name.append(label);
    const tracked = cell(entry.tracked);
    tracked.classList.add('pr-4');
    tr.append(name, cell(entry.sample), cell(entry.gsc), cell(entry.bing), tracked);
    return tr;
  });
  const table = miniTable(
    [{ label: 'Platform', className: 'w-28' }, { label: 'Site sample' }, { label: 'Search Console' }, { label: 'Bing' }, { label: 'Tracked prompts', className: 'w-40' }],
    rows,
  );
  return fpCard({ key: 'fp.coverage', title: 'What each data set covers', body: framedTable(table) });
}

function demandCard() {
  const ids = seriesOf(scope());
  const prompts = ids.flatMap((id) => promptsOf(id).slice().sort((a, b) => b.v - a.v).slice(0, Math.ceil(6 / ids.length)));
  const rows = prompts.map((prompt) => {
    const answer = answerOf(prompt);
    const tr = el('tr', 'h-row-compact border-t border-border-subtle hover:bg-surface-hover cursor-pointer');
    const name = el('td', 'pl-4 pr-2 min-w-0');
    const button = el('button', 'w-full min-w-0 text-left truncate text-foreground rounded-sm hover:underline focus-visible:focus-ring', prompt.q);
    button.type = 'button';
    button.dataset.tip = `${prompt.q}. Open the answer`;
    if (ids.length > 1) {
      const line = el('span', 'flex min-w-0 items-center gap-2');
      line.append(engineMark(MARKETS[prompt.p].engine), button);
      name.append(line);
    } else name.append(button);
    const pages = el('td', 'px-2 min-w-0 truncate text-foreground-secondary', answer.own.map((source) => pathOf(source.url)).slice(0, 1).join(''));
    const volume = el('td', 'px-2 pr-4 num text-right text-foreground', formatInteger(prompt.v));
    tr.append(name, pages, volume);
    tr.addEventListener('click', () => openRow('fp-prompt', prompt.id, tr));
    return tr;
  });
  const table = miniTable([{ label: 'Prompt' }, { label: 'Your page cited', className: 'w-52' }, { label: 'AI search volume', className: 'w-40 text-right' }], rows);
  return fpCard({ key: 'fp.demand', title: 'Prompts with the most AI search volume that cite your site', body: framedTable(table) });
}

function renderOverview(data) {
  const grid = el('div', 'grid grid-cols-1 @2xl:grid-cols-12 gap-3');
  const wrap = el('div', '@container');
  const all = scope() === 'all';
  const place = (card, span) => {
    card.classList.add(span);
    grid.append(card);
  };
  place(trendCard(), '@2xl:col-span-7');
  place(pagesCard(data), '@2xl:col-span-5');
  place(demandMonthsCard(), '@2xl:col-span-7');
  place(citedMixCard(), '@2xl:col-span-5');
  place(domainsCard(data), '@2xl:col-span-5');
  place(sectionsCard(data), '@2xl:col-span-7');
  place(bandsCard(), '@2xl:col-span-5');
  place(freshnessCard(), '@2xl:col-span-7');
  place(demandCard(), all ? '@2xl:col-span-7' : '@2xl:col-span-12');
  if (all) place(platformMixCard(data), '@2xl:col-span-5');
  place(coverageCard(), '@2xl:col-span-12');
  wrap.append(grid);
  body.replaceChildren(wrap);
  mounts.splice(0).forEach((mount) => mount());
}

// -------------------------------------------------------------------------------------------------
// Pages

let pageOrder = [];

function pageColumns(showOwner, total, top) {
  return [
    {
      key: 'page',
      label: 'Page',
      width: null,
      sortable: true,
      cell: (row) => {
        const node = el('span', 'min-w-0 truncate text-foreground');
        // Your pages show their path; a page of another site, or of a subdomain of yours, shows its host first
        if (row.owner || hostOf(row.url) !== SITE) node.append(el('span', 'text-foreground-tertiary', hostOf(row.url)), row.path);
        else node.append(row.path);
        node.dataset.tip = row.title ? `${row.title} (${row.url})` : row.url;
        return node;
      },
    },
    ...(showOwner ? [{ key: 'owner', label: 'Site', width: 140, cell: (row) => el('span', 'text-foreground', row.owner === 'competitor' ? 'Competitor' : 'Other site') }] : []),
    ...(scope() === 'all' ? [{ key: 'platforms', label: 'Platform', width: 96, tip: 'The platforms whose answers cite this page', cell: (row) => platformMarks(row.platforms) }] : []),
    { key: 'answers', label: 'Answers', width: 104, sortable: true, tip: 'Answers in the sample that cite this page', cell: (row) => el('span', 'num text-foreground', formatInteger(row.answers)) },
    {
      key: 'share',
      label: 'Share',
      width: 168,
      sortable: true,
      tip: showOwner ? 'The share of the answers that cite you that also cite this page' : 'The share of the answers that cite you that cite this page',
      cell: (row) => {
        const wrap = el('span', 'flex items-center gap-2');
        const bar = el('span', 'bar-column w-24 shrink-0');
        bar.style.width = `${Math.max(14, Math.round((row.answers / top) * 96))}px`;
        bar.style.setProperty('--bar-color', `var(--${showOwner ? OWNER_TOKEN[row.owner] : scopeToken()})`);
        bar.setAttribute('aria-hidden', 'true');
        wrap.append(bar, el('span', 'num text-foreground-secondary', pct0(row.answers / total)));
        return wrap;
      },
    },
    { key: 'volume', label: 'AI search volume', width: 136, sortable: true, tip: scope() === 'all' ? 'Modeled demand is not added across platforms. Choose one platform to see it.' : 'Modeled demand, summed over the prompts of those answers', cell: (row) => el('span', `num ${row.volume === null ? 'text-foreground-tertiary' : 'text-foreground'}`, volumeText(row.volume)) },
    { key: 'first', label: 'First seen', width: 120, sortable: true, tip: 'The first day the sample recorded an answer that cites this page', cell: (row) => el('span', 'text-foreground-secondary whitespace-nowrap', dateText(row.first)) },
    { key: 'last', label: 'Last seen', width: 120, sortable: true, tip: 'The latest day the sample recorded an answer that cites this page', cell: (row) => el('span', 'text-foreground-secondary whitespace-nowrap', dateText(row.last)) },
  ];
}

function renderPages(data) {
  const own = ownPages(scope());
  const other = otherPages(scope());
  const owner = state.owner;
  const all = (owner === 'own' ? own : other).map((page) => ({ ...page, owner: owner === 'own' ? undefined : page.owner }));
  const sort = state.pageSort;
  const value = (row, key) => (key === 'page' ? row.url : key === 'share' ? row.answers : key === 'last' ? row.last : key === 'first' ? row.first : row[key] ?? 0);
  const visible = sorted(all.filter((row) => matches(`${row.url} ${row.title}`)), sort, value);
  pageOrder = visible.map((row) => row.id);
  const group = el('div', 'inline-flex max-w-full overflow-x-auto rounded-md border border-border bg-surface p-0.5');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Whose pages');
  OWNERS.forEach((entry) => {
    const pressed = owner === entry.id;
    const text = self(entry.label);
    const button = el('button', `h-6 px-2 shrink-0 rounded-sm flex items-center gap-1.5 whitespace-nowrap focus-visible:focus-ring ${pressed ? 'bg-primary-subtle text-primary-text type-body-strong' : 'type-body text-foreground-secondary hover:bg-surface-hover hover:text-foreground'}`);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(pressed));
    button.append(el('span', '', text), el('span', 'num type-meta', formatInteger(entry.id === 'own' ? own.length : other.length)));
    button.addEventListener('click', () => set({ owner: entry.id, pageSort: { key: 'answers', dir: 'desc' } }));
    group.append(button);
  });
  const table = buildTable({
    columns: pageColumns(owner === 'other', data.answers, Math.max(...all.map((row) => row.answers), 1)),
    rows: visible,
    sort,
    onSort: (next) => set({ pageSort: next }),
    open: (row, opener) => openRow('fp-page', row.id, opener),
    openLabel: (row) => row.path,
  });
  const empty = visible.length === 0 ? (state.search !== '' ? { title: 'No page matches', text: `No page contains "${state.search}".`, action: { label: 'Clear search', run: () => set({ search: '' }) } } : { title: 'No pages yet', text: 'No answer in the sample cites a page in this market.' }) : null;
  body.replaceChildren(tablePanel({ barLeft: group, searchLabel: 'Search pages', table, empty, footer: `${plural(visible.length, 'page')}${owner === 'own' ? ` of ${SITE}` : ' cited in the same answers'}` }));
}

// -------------------------------------------------------------------------------------------------
// Prompts

let promptOrder = [];

function renderPrompts(data) {
  const sort = state.promptSort;
  const rows = promptsOf(scope()).map((prompt) => ({ ...answerOf(prompt), id: prompt.id }));
  const value = (row, key) => (key === 'prompt' ? row.q : key === 'pages' ? row.own.length : key === 'sources' ? row.sources.length : key === 'last' ? row.l : row.v);
  const visible = sorted(rows.filter((row) => matches(row.q)), sort, value);
  promptOrder = visible.map((row) => row.id);
  const all = scope() === 'all';
  const chatGpt = scope() === 'chat_gpt';
  const columns = [
    { key: 'prompt', label: 'Prompt', width: null, sortable: true, cell: (row) => el('span', 'min-w-0 truncate text-foreground', row.q) },
    ...(all ? [{ key: 'platform', label: 'Platform', width: 96, cell: (row) => platformMarks([row.p]) }] : []),
    { key: 'volume', label: 'AI search volume', width: 136, sortable: true, tip: all ? 'The modeled volume of two platforms is not added, so a prompt has none under All platforms. Choose one platform to see it.' : 'The modeled search volume of the prompt.', cell: (row) => el('span', 'num text-foreground', formatInteger(row.v)) },
    { key: 'pages', label: 'Pages cited', width: 120, sortable: true, tip: 'How many pages of the brand the answer cites.', cell: (row) => el('span', 'num text-foreground', formatInteger(row.own.length)) },
    { key: 'sources', label: 'Sites cited', width: 120, sortable: true, tip: 'How many links the answer lists.', cell: (row) => el('span', 'num text-foreground', formatInteger(row.sources.length)) },
    ...(chatGpt ? [{ key: 'fanout', label: 'Fan-out queries', width: 148, tip: 'The searches ChatGPT ran to build the answer. Google AI Overview data has none.', cell: (row) => el('span', row.fo.length === 0 ? 'text-foreground-tertiary' : 'num text-foreground', row.fo.length === 0 ? 'None' : formatInteger(row.fo.length)) }] : []),
  ];
  const table = buildTable({ columns, rows: visible, sort, onSort: (next) => set({ promptSort: next }), open: (row, opener) => openRow('fp-prompt', row.id, opener), openLabel: (row) => row.q });
  const empty = visible.length === 0 ? { title: 'No prompt matches', text: `No prompt contains "${state.search}".`, action: { label: 'Clear search', run: () => set({ search: '' }) } } : null;
  const note = el('p', 'type-meta num md:whitespace-nowrap');
  note.append(el('span', 'type-body-strong text-foreground', formatInteger(data.answers)), self(' prompts whose answer cites you, whether or not you track them'));
  body.replaceChildren(tablePanel({ barLeft: note, searchLabel: 'Search prompts', table, empty, footer: plural(visible.length, 'prompt') }));
}

// -------------------------------------------------------------------------------------------------
// Competition

/** A panel of the Competition tab as the app draws it: a header bar with the title and what it counts, then a table, no search or footer. */
function tableCard({ title, meta, table, emptyNote }) {
  const panel = el('section', 'flex flex-col overflow-hidden rounded-lg border border-border bg-surface');
  const head = el('div', 'flex items-center gap-2 px-4 min-h-12 py-3');
  head.append(el('h2', 'type-section-title', title), el('span', 'type-meta', meta));
  const scroller = el('div', 'relative isolate overflow-x-auto');
  scroller.append(table ?? el('p', 'px-4 pb-4 type-body text-foreground-secondary', emptyNote));
  panel.append(head, scroller);
  return panel;
}

const siteBar = (answers, top, token, width = 'w-40') => {
  const box = el('div', width);
  const fill = el('div', 'bar-column');
  fill.style.width = `${Math.max(1, Math.round((answers / top) * 100))}%`;
  fill.style.minWidth = '14px';
  fill.style.setProperty('--bar-color', `var(--${token})`);
  box.setAttribute('aria-hidden', 'true');
  box.append(fill);
  return box;
};

function renderCompetition(data) {
  const rivals = competitors();
  const grid = el('div', 'flex flex-col gap-4');

  // The tracked competitors, read in the Google AI Overview sample only
  const rivalsMeta = `Counted in ${MARKETS.google.label} for ${MARKETS.google.location}`;
  if (rivals.length === 0) {
    grid.append(tableCard({ title: 'Competitors', meta: rivalsMeta, emptyNote: `Competitor counts are read for the project's own site, ${PROJECT_SITE}. Reading another brand reads that brand only.` }));
  } else if (scope() === 'chat_gpt') {
    grid.append(tableCard({ title: 'Competitors', meta: rivalsMeta, emptyNote: 'Competitor counts were read for Google AI Overview in India. Choose that platform to compare.' }));
  } else {
    const top = Math.max(...rivals.map((row) => row.answers), 1);
    const columns = [
      { key: 'site', label: 'Site', width: null, cell: (row) => el('span', 'min-w-0 truncate text-foreground', row.domain) },
      { key: 'type', label: 'Type', width: 165, cell: (row) => (row.owner === 'own' ? el('span', 'inline-flex shrink-0 items-center gap-1 type-micro whitespace-nowrap h-badge rounded-sm border border-transparent px-2 bg-positive-subtle text-positive-text', 'Your site') : el('span', 'text-foreground', 'Competitor')) },
      { key: 'answers', label: 'Answers', width: 146, cell: (row) => el('span', 'num text-foreground', formatInteger(row.answers)) },
      { key: 'bar', label: '', width: 317, cell: (row) => siteBar(row.answers, top, row.owner === 'own' ? 'chart-1' : 'chart-2', 'w-full') },
      { key: 'volume', label: 'AI search volume', width: 264, className: 'text-right', cellClass: 'text-right', cell: (row) => el('span', 'num text-foreground', formatInteger(row.volume)) },
    ];
    grid.append(tableCard({ title: 'Competitors', meta: rivalsMeta, table: buildTable({ columns, rows: rivals.map((row) => ({ ...row, id: row.domain })), compact: true }) }));
  }

  // The sites cited with you: the 25 cited most
  const domains = coDomains(scope()).filter((entry) => entry.owner !== 'own');
  const shown = domains.slice(0, 25);
  const topAnswers = Math.max(...shown.map((row) => row.answers), 1);
  const columns = [
    { key: 'site', label: 'Site', width: null, cell: (row) => el('span', 'min-w-0 truncate text-foreground', row.domain) },
    { key: 'type', label: 'Type', width: 154, cell: (row) => el('span', 'text-foreground', OWNER_TEXT[row.owner]) },
    { key: 'answers', label: 'Answers', width: 138, tip: 'Answers that cite you and this site', cell: (row) => el('span', 'num text-foreground', formatInteger(row.answers)) },
    {
      key: 'share',
      label: 'Share',
      width: 356,
      tip: 'The share of the answers that cite you that also cite this site',
      cell: (row) => {
        const wrap = el('span', 'flex items-center gap-2');
        wrap.append(siteBar(row.answers, topAnswers, 'chart-2'), el('span', 'num text-foreground-secondary', pct0(row.answers / data.answers)));
        return wrap;
      },
    },
    { key: 'volume', label: 'AI search volume', width: 248, tip: scope() === 'all' ? 'Modeled demand is not added across platforms. Choose one platform to see it.' : 'Modeled demand, summed over those answers', cell: (row) => el('span', row.volume === null ? 'text-foreground-tertiary' : 'num text-foreground', row.volume === null ? 'No volume' : formatInteger(row.volume)) },
  ];
  grid.append(tableCard({ title: 'Sites cited in the same answers', meta: `${shown.length} of ${domains.length} sites`, table: shown.length === 0 ? null : buildTable({ columns, rows: shown.map((row) => ({ ...row, id: row.domain })), compact: true }), emptyNote: 'No other site is cited in the answers that cite your site.' }));
  body.replaceChildren(grid);
}

// -------------------------------------------------------------------------------------------------
// First-party reports

export function kv(label, value, extra) {
  const item = el('div', 'flex min-w-0 flex-col');
  item.append(el('dt', 'type-label text-foreground-tertiary', label));
  const dd = el('dd', 'flex items-baseline gap-1.5 num type-metric-sm text-foreground', value);
  if (extra) dd.append(extra);
  item.append(dd);
  return item;
}

function renderFirstParty() {
  const grid = el('div', 'grid grid-cols-1 @2xl:grid-cols-2 gap-4');
  const wrap = el('div', '@container');
  const change = (SEARCH_CONSOLE.impressions - SEARCH_CONSOLE.previous) / SEARCH_CONSOLE.previous;
  const summaryList = el('dl', 'grid grid-cols-2 gap-3 pb-3');
  summaryList.append(
    kv('Impressions', formatInteger(SEARCH_CONSOLE.impressions), el('span', 'type-meta num', formatRelativeChange(change))),
    kv('Previous 28 days', formatInteger(SEARCH_CONSOLE.previous)),
  );
  const split = (title, entries) => {
    const section = el('div', 'flex flex-col');
    section.append(el('h3', 'type-subsection-title pt-1', title), barList(entries.map(([label, share], at) => ({ label, value: share, barToken: BAR_COLORS[at % BAR_COLORS.length] })), { max: 1, valueText: pct0, always: true }));
    return section;
  };
  const note = el('p', 'pt-3 type-meta', `AI Overviews and AI Mode together, by page, country, device and day. No queries and no split between the two. Data starts ${SEARCH_CONSOLE.since}; Google does not backfill.`);
  grid.append(
    card({
      key: 'fp.gsc',
      title: 'Search Console',
      meta: 'impressions in AI Overviews and AI Mode, last 28 days',
      tools: [sampleBadge('Sample data')],
      body: [summaryList, split('Countries', SEARCH_CONSOLE.countries), split('Devices', SEARCH_CONSOLE.devices), note],
    }),
  );
  const connect = el('button', SMALL_BUTTON, 'Connect Bing Webmaster Tools');
  connect.type = 'button';
  connect.dataset.previewNote = 'Connecting Bing Webmaster Tools';
  const bing = emptyBody('Bing Webmaster Tools is not connected', 'Shows citations of your pages in Copilot and Bing AI answers, with a sample of the queries the AI used and the pages cited, for about 3 months. It has no clicks.');
  bing.append(connect);
  grid.append(card({ key: 'fp.bing', title: 'Bing AI Performance', meta: 'citations in Copilot and Bing AI answers', body: bing }));
  wrap.append(grid);
  body.replaceChildren(wrap);
}

// -------------------------------------------------------------------------------------------------
// Drawers: a page, and a prompt with its answer

const platformBadge = (id) => {
  const there = MARKETS[id];
  const badge = el('span', `${NEUTRAL_BADGE} gap-1.5`);
  badge.append(...(id === 'all' ? [] : [engineMark(there.engine)]), `${there.label}, ${there.location}`);
  return badge;
};

function header({ title: text, context, platform }) {
  ui.$('#inspector-title').textContent = text;
  ui.$('[data-inspector-badges]', inspector).replaceChildren(platformBadge(platform));
  ui.$('[data-inspector-context]', inspector).textContent = context;
}

function addressRow(url) {
  const address = el('div', 'flex items-center gap-2 min-w-0 rounded-md border border-border-subtle bg-surface-subtle px-2 h-control-sm');
  address.append(icon('link', 'size-icon-sm shrink-0 text-foreground-tertiary'), el('span', 'min-w-0 flex-1 truncate type-body text-foreground', url.replace(/^https?:\/\//, '')));
  const copy = el('button', 'size-6 shrink-0 rounded-md flex items-center justify-center text-foreground-tertiary hover:bg-surface-hover hover:text-foreground focus-visible:focus-ring');
  copy.type = 'button';
  copy.dataset.tip = 'Copy address';
  copy.setAttribute('aria-label', 'Copy address');
  copy.append(icon('copy', 'size-icon-sm'));
  copy.addEventListener('click', () => {
    navigator.clipboard?.writeText(url).then(
      () => ui.toast({ title: 'Address copied', tone: 'success' }),
      () => ui.toast({ title: 'Could not copy the address', description: 'Copy it from the field instead.', tone: 'error' }),
    );
  });
  const open = el('button', 'size-6 shrink-0 rounded-md flex items-center justify-center text-foreground-tertiary hover:bg-surface-hover hover:text-foreground focus-visible:focus-ring');
  open.type = 'button';
  open.dataset.tip = 'Open the page';
  open.dataset.previewNote = 'Opening the cited page';
  open.setAttribute('aria-label', 'Open the page in a new tab');
  open.append(icon('external-link', 'size-icon-sm'));
  address.append(copy, open);
  return address;
}

function fillPage(url) {
  const page = [...ownPages(scope()), ...otherPages(scope())].find((entry) => entry.id === url);
  const order = state.tab === 'pages' ? pageOrder : [];
  const at = order.indexOf(url);
  header({ title: page.title || page.path, context: `${page.owner ? 'Cited page' : 'Your page'}${at >= 0 ? ` · ${at + 1} of ${order.length}` : ''} · ${plural(page.answers, 'answer')}`, platform: page.platforms.length === 1 ? page.platforms[0] : 'all' });
  const ids = page.ids;
  const rows = ids.map((id) => {
    const prompt = promptsOf(scope()).find((entry) => entry.id === id);
    const tr = el('tr', 'h-row-compact border-t border-border-subtle hover:bg-surface-hover');
    const name = el('td', 'pl-4 pr-2 min-w-0');
    const button = el('button', 'w-full min-w-0 text-left truncate text-foreground rounded-sm hover:underline focus-visible:focus-ring', prompt.q);
    button.type = 'button';
    button.dataset.tip = `${prompt.q}. Open its answer`;
    button.addEventListener('click', () => openRow('fp-prompt', id, button));
    name.append(button);
    tr.append(name, el('td', 'px-2 pr-4 num text-right text-foreground', formatInteger(prompt.v)));
    return tr;
  });
  panelOf('fp-page-prompts').replaceChildren(
    card({
      key: 'fp.page.prompts',
      title: 'Prompts whose answer cites this page',
      meta: plural(rows.length, 'prompt'),
      body: miniTable([{ label: 'Prompt' }, { label: 'AI search volume', className: 'w-40 text-right' }], rows),
      flush: true,
    }),
  );
  const summaryList = el('dl', 'grid grid-cols-3 gap-3');
  summaryList.append(kv('Answers', formatInteger(page.answers)), kv('AI search volume', volumeText(page.volume)), kv('Last seen', dateText(page.last)));
  const together = new Map();
  ids.forEach((id) => {
    const answer = answerOf(promptsOf(scope()).find((entry) => entry.id === id));
    new Set(answer.sources.map((source) => source.domain)).forEach((domain) => together.set(domain, (together.get(domain) ?? 0) + 1));
  });
  const pageDomain = page.domain ?? SITE;
  const list = [...together.entries()]
    .filter(([domain]) => domain !== pageDomain)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([domain, count]) => ({ label: domain, value: count, barToken: OWNER_TOKEN[ownerOf(domain)] }));
  panelOf('fp-page-about').replaceChildren(
    card({ key: 'fp.page.about', title: 'This page', body: [summaryList, el('div', 'pt-3', ''), addressRow(url)] }),
    card({ key: 'fp.page.with', title: 'Cited beside it', meta: 'answers', body: list.length === 0 ? emptyBody('Cited alone', 'No other domain appears in these answers.') : rankList(list) }),
  );
}

function fillPrompt(id) {
  const prompt = promptsOf(scope()).find((entry) => entry.id === id);
  const answer = answerOf(prompt);
  const order = state.tab === 'prompts' ? promptOrder : [];
  const at = order.indexOf(id);
  header({ title: prompt.q, context: `Prompt${at >= 0 ? ` · ${at + 1} of ${order.length}` : ''} · ${formatInteger(prompt.v)} modeled searches`, platform: prompt.p });
  const summaryList = el('dl', 'grid grid-cols-3 gap-3');
  summaryList.append(kv('First seen', dateText(prompt.f)), kv('Last seen', dateText(prompt.l)), kv(self('Your pages'), formatInteger(answer.own.length)));
  const text = el('p', 'type-prose text-foreground pt-3', prompt.a);
  const parts = [summaryList, text];
  if (prompt.fo.length > 0) {
    const queries = el('ul', 'flex flex-col gap-1 pt-3');
    prompt.fo.forEach((query) => {
      const item = el('li', 'flex items-start gap-2 type-body text-foreground-secondary');
      item.append(icon('search', 'size-icon-sm mt-0.5 shrink-0 text-foreground-tertiary'), el('span', 'min-w-0 wrap-anywhere', query));
      queries.append(item);
    });
    parts.push(el('h3', 'type-subsection-title pt-4', 'Searches ChatGPT ran'), queries);
  }
  panelOf('fp-prompt-answer').replaceChildren(card({ key: 'fp.prompt.answer', title: 'Answer', body: parts }));
  const rows = answer.sources.map((source, index) => {
    const tr = el('tr', `h-row-compact border-t border-border-subtle ${source.owner === 'own' ? 'bg-primary-subtle' : ''}`);
    const rank = el('td', 'pl-4 pr-2 num text-foreground-tertiary', String(index + 1));
    const page = el('td', 'px-2 min-w-0');
    const link = el('span', 'block min-w-0 truncate text-foreground');
    link.append(el('span', 'text-foreground-tertiary', source.domain), pathOf(source.url));
    link.dataset.tip = source.title ? `${source.title} (${source.url})` : source.url;
    page.append(link);
    const owner = el('td', 'px-2 pr-4');
    owner.append(source.owner === 'own' ? el('span', 'type-body-strong text-primary-text', self('You')) : ownerLabel(source.owner));
    tr.append(rank, page, owner);
    return tr;
  });
  panelOf('fp-prompt-sources').replaceChildren(
    card({ key: 'fp.prompt.sources', title: 'Sources in the answer', meta: plural(rows.length, 'page'), body: miniTable([{ label: '#', className: 'w-10' }, { label: 'Page' }, { label: 'Type', className: 'w-28' }], rows), flush: true }),
  );
}

ui.registerInspectorType('fp-page', {
  noun: 'page',
  back: 'Site footprint',
  width: 640,
  defaultTab: 'fp-page-prompts',
  has: (id) => [...ownPages(scope()), ...otherPages(scope())].some((page) => page.id === id),
  fill: fillPage,
  order: () => pageOrder,
});
ui.registerInspectorType('fp-prompt', {
  noun: 'prompt',
  back: 'Site footprint',
  width: 640,
  defaultTab: 'fp-prompt-answer',
  has: (id) => promptsOf(scope()).some((prompt) => prompt.id === id),
  fill: fillPrompt,
  order: () => promptOrder,
});

/** Fills an open drawer again after the page drew, or closes it when its record is not in this platform. */
function refreshInspector() {
  const open = ui.inspectorState();
  if (!open.open || (open.type !== 'fp-page' && open.type !== 'fp-prompt')) return;
  if (!hasData()) {
    ui.closeInspector(true);
    return;
  }
  const present = open.type === 'fp-page' ? [...ownPages(scope()), ...otherPages(scope())].some((page) => page.id === open.id) : promptsOf(scope()).some((prompt) => prompt.id === open.id);
  if (present) (open.type === 'fp-page' ? fillPage : fillPrompt)(open.id);
  else ui.closeInspector(true);
}

// -------------------------------------------------------------------------------------------------
// Drawing

/** A brand that has not been read: what is already known, what a read costs, and the choice to read it. */
function noReadCard() {
  const entry = brandList().find((brand) => brand.domain === state.brand);
  const known = TRACKED.find((rival) => rival.domain === state.brand);
  const empty = emptyBody(`${state.brand} has not been read yet`, `Site footprint reads one site at a time. Reading ${state.brand} for Google AI Overview and ChatGPT costs up to about $${ESTIMATE_USD.toFixed(2)}, and you confirm the amount first.`);
  if (known) empty.append(el('p', 'type-meta max-w-md pt-2', `Already known from the competitor comparison: cited in ${plural(known.answers, 'answer')} in ${MARKETS.google.label}, ${MARKETS.google.location}, with ${formatInteger(known.volume)} modeled searches.`));
  const actions = el('div', 'flex flex-wrap items-center justify-center gap-2 pt-3');
  const read = el('button', 'h-control-sm px-2 rounded-md bg-primary text-primary-foreground type-body-strong flex items-center gap-1.5 whitespace-nowrap hover:bg-primary-hover focus-visible:focus-ring', 'Read now');
  read.type = 'button';
  read.addEventListener('click', () => ui.toast({ title: 'Reading is not wired in the preview', description: `The app asks you to confirm up to about $${ESTIMATE_USD.toFixed(2)} first, then reads ${state.brand}.`, tone: 'info' }));
  actions.append(read);
  if (entry?.kind === 'added') {
    const drop = el('button', SMALL_BUTTON, 'Remove brand');
    drop.type = 'button';
    drop.addEventListener('click', () => dropBrand(state.brand));
    actions.append(drop);
  }
  const back = el('button', SMALL_BUTTON, `Back to ${PROJECT_SITE}`);
  back.type = 'button';
  back.addEventListener('click', () => set({ brand: PROJECT_SITE }));
  actions.append(back);
  empty.append(actions);
  return card({ key: 'fp.no-read', title: 'Not read yet', meta: `${BRAND_NOTE[entry?.kind ?? 'added'].toLowerCase()}, ${state.brand}`, body: empty });
}

/** Search Console and Bing report only on sites the project has verified. */
function ownSiteOnlyCard() {
  const empty = emptyBody('These reports cover your own site only', `Search Console and Bing report on sites you have verified with them, so there is nothing to show for ${state.brand}.`);
  const back = el('button', `${SMALL_BUTTON} mt-3`, `Back to ${PROJECT_SITE}`);
  back.type = 'button';
  back.addEventListener('click', () => set({ brand: PROJECT_SITE }));
  empty.append(back);
  return card({ key: 'fp.own-only', title: 'First-party reports', body: empty });
}

/** Gemini and AI Mode: the data source has no answers for them, so the page says so instead of drawing empty charts. */
function noDataCard() {
  const label = platformOptions.find((option) => option.id === state.platform)?.label ?? 'This platform';
  const empty = emptyBody(`${label} is not in this data source`, 'It holds Google AI Overview and ChatGPT answers only. The prompts you track on Gemini and Google AI Mode are on the Prompts page and the AI visibility Overview.');
  const back = el('button', SMALL_BUTTON, 'Show all platforms');
  back.type = 'button';
  back.addEventListener('click', () => set({ platform: 'all' }));
  empty.append(back);
  return card({ key: 'fp.no-data', title: 'No data for this platform', body: empty });
}

function renderTab(keepFocus = false) {
  const data = summary(scope());
  if (!keepFocus) disposeCharts();
  if (state.tab === 'first-party' ? !isProject() : !hasData()) {
    body.replaceChildren(state.tab === 'first-party' ? ownSiteOnlyCard() : noReadCard());
    ui.syncActiveRow();
    return;
  }
  if (scope() === null && state.tab !== 'first-party') {
    body.replaceChildren(noDataCard());
    ui.syncActiveRow();
    return;
  }
  if (state.tab === 'overview') renderOverview(data);
  else if (state.tab === 'pages') renderPages(data);
  else if (state.tab === 'prompts') renderPrompts(data);
  else if (state.tab === 'competition') renderCompetition(data);
  else renderFirstParty();
  ui.syncActiveRow();
}

function render() {
  if (ui.currentRoute().view !== 'footprint') return;
  // Every figure below is read from the site in view; a brand that has not been read leaves the last one loaded
  if (hasData()) useBrand(state.brand);
  brandSelect.refresh();
  platformFilter.render();
  renderMarket();
  renderStrip(summary(scope()));
  // The reports of Google and Bing are not part of the sample, so the sample's scope and measures step aside
  const firstParty = state.tab === 'first-party';
  exportButton.disabled = firstParty;
  topBar.mount();
  marketChip.hidden = firstParty;
  stripGroup.hidden = firstParty;
  const sampled = summary(scope())?.answers ?? 0;
  sourceText.textContent = firstParty || !hasData() ? '' : `Showing ${formatInteger(sampled)} of ${formatInteger(sampled)} answers`;
  refreshButton.hidden = firstParty || !hasData();
  renderTabs();
  renderTab();
  refreshInspector();
}

const tabFromRoute = (section) => (TABS.some((tab) => tab.id === section) ? section : 'overview');

window.addEventListener('preview-route', (event) => {
  if (event.detail.view !== 'footprint') return;
  state.tab = tabFromRoute(event.detail.section);
  readUrl();
  render();
});
window.addEventListener('preview-leave', (event) => {
  if (event.detail.from !== 'footprint') return;
  hideTopbarMarket();
  topBar.unmount();
  // This page's query must not follow the person to the next page
  disposeCharts();
  history.replaceState(null, '', location.pathname + location.hash);
});

if (ui.currentRoute().view === 'footprint') {
  state.tab = tabFromRoute(ui.currentRoute().section);
  readUrl();
  render();
  // Another page's script clears the shared chart registry while the modules load, so the page draws once more after them
  if (document.readyState !== 'complete') window.addEventListener('load', () => render(), { once: true });
  // A shared link restores the drawer (?inspect=fp-page:<url>, ?inspect=fp-prompt:<id>)
  const shared = new URLSearchParams(location.search).get('inspect') ?? '';
  if (shared.startsWith('fp-page:')) ui.openInspector(shared.slice('fp-page:'.length), undefined, 'fp-page');
  if (shared.startsWith('fp-prompt:')) ui.openInspector(shared.slice('fp-prompt:'.length), undefined, 'fp-prompt');
}
