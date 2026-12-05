/* global window */
/**
 * The keyword drawer of the Cannibalization page, in the right inspector (440 px, inspect=cann-keyword:<id>). Its tab
 * list and empty panels are in index.html, because interactions.js wires inspector tabs once at load.
 *
 * - Evidence: what the detector found in a sentence, the three figures behind it, one line per page of the rank over
 *   time (the chart that shows both co-ranking and switching), the causes worth checking (hypotheses, said so). The pages
 *   table, with each page's Search Console numbers and the set-as-target button, sits under the three figures.
 * - Timeline: which page ranked on each check, one lane per page, and the confirmed switches.
 * - Notes: what the team wrote about the keyword (the page drawer's box and list, kept per keyword).
 *
 * It reads the scope of the page behind it, so its numbers match the table, and fills again when the scope changes.
 */
import { formatInteger, formatPercent } from './vendor/format/number.js';
import { DAYS, MIN_CHECKS, OWN_DOMAIN, VERDICTS, dateOf, pageKeys, pageOf, titleOverlap } from './canni-data.js';
import { NEUTRAL_BADGE, el, emptyBody, icon, tableToggle } from './aiov-parts.js';
import { MARKER_SHAPES, chartHost, mountChart } from './aiov-charts.js';
import { activePages } from './il-model.js';
import { noteCount, notesTab } from './il-notes.js';
import { keywordNotesSubject } from './notes-samples.js';

/** The market the ranks are read for (the page shows it in the top bar). */
const MARKET = 'India';

const ui = window.PreviewUI;
const charts = window.PreviewCharts;
const inspector = ui.$('#inspector');
const panel = (name) => ui.$(`[data-panel="${name}"]`, inspector);
const pct0 = (ratio) => formatPercent(ratio, { decimals: 0 });
const plural = (n, one, many = `${one}s`) => `${formatInteger(n)} ${n === 1 ? one : many}`;

let page = null;
let disposeRank = null;
let asTable = false;


function rowOf(id) {
  return page.rows().find((row) => row.id === id);
}

/** The "i" button of the drawer (a 24 px ghost icon button): its words show on hover or focus. */
function infoTip(label, tip) {
  const button = el('button', 'size-6 shrink-0 rounded-md inline-flex items-center justify-center text-foreground-secondary hover:bg-surface-hover hover:text-foreground focus-visible:focus-ring');
  button.type = 'button';
  button.dataset.tip = tip;
  button.setAttribute('aria-label', label);
  button.append(icon('info', 'size-icon-sm'));
  return button;
}

/** One card of the drawer body (the app's InspectorSection): 48 px header with icon, title, meta and one control. */
function section({ title, icon: glyph, meta, action, flush = false, body }) {
  const root = el('section', `rounded-lg border border-border bg-surface${flush ? ' overflow-hidden' : ''}`);
  const head = el('div', `flex items-center gap-2 px-4 ${meta === undefined ? 'h-12' : 'min-h-12 py-3'}`);
  if (glyph) head.append(icon(glyph, 'size-icon shrink-0 text-foreground-tertiary'));
  const text = el('div', `min-w-0 flex-1 ${meta === undefined ? 'flex items-baseline gap-2' : 'flex flex-wrap items-baseline gap-x-2 gap-y-0'}`);
  text.append(el('h3', `min-w-0 ${meta === undefined ? 'truncate' : 'wrap-anywhere'} type-subsection-title`, title));
  if (meta !== undefined) text.append(el('span', 'min-w-0 num type-meta wrap-anywhere', meta));
  head.append(text);
  if (action) {
    const holder = el('div', 'shrink-0');
    holder.append(action);
    head.append(holder);
  }
  const content = el('div', flush ? '' : 'px-4 pb-4');
  content.append(...(Array.isArray(body) ? body : [body]));
  root.append(head, content);
  return root;
}

/** One figure: its name with an "i" button that says what it counts, then the number. */
function kv(label, value, tip) {
  const item = el('div', 'flex min-w-0 flex-col');
  const name = el('dt', 'flex items-center gap-0.5 type-label text-foreground-tertiary', label);
  name.append(infoTip(`About ${label}`, tip));
  item.append(name, el('dd', 'num type-section-title text-foreground', value));
  return item;
}

/** Why a keyword has no verdict, in one line. A keyword with a verdict shows its three figures and no sentence. */
function noVerdictLine(row) {
  const { now } = row;
  if (now.verdict === 'unranked') return 'None of your pages ranked in the top 100.';
  if (now.verdict === 'insufficient') {
    const [first, second] = now.pages;
    if (now.events.length > 0) return `The ranking page changed ${now.events.length === 1 ? 'once' : `${now.events.length} times`} in ${plural(now.rankedChecks, 'check')}. Too early for a verdict.`;
    if (second) return `${pageOf(second.page).path} also ranked on ${second.ranked} of ${now.rankedChecks} checks, beside ${pageOf(first.page).path}. Too early for a verdict.`;
    return `${now.rankedChecks} of ${MIN_CHECKS} checks so far.`;
  }
  return null;
}

function header(row) {
  const at = page.order().indexOf(row.id);
  ui.$('#inspector-title').textContent = row.keyword;
  ui.$('[data-inspector-badges]', inspector).replaceChildren(page.verdictBadge(row.now.verdict), ui.badge(MARKET), ui.badge(row.device === 'desktop' ? 'Desktop' : 'Mobile'), ui.badge(`Last ${row.days} days`));
  ui.$('[data-inspector-context]', inspector).textContent = `Keyword${at >= 0 ? ` · ${at + 1} of ${page.order().length}` : ''} · ${plural(row.volume, 'search', 'searches')} a month · ${row.group}`;
}

// -------------------------------------------------------------------------------------------------
// Evidence

function rankChart(row, shown) {
  const window = row.series.checks.slice(DAYS - row.days);
  const keys = pageKeys(row.now);
  const labels = window.map((check) => dateOf(check.d));
  const lines = shown.map((id) => ({ id, name: `${keys.get(id).letter}: ${pageOf(id).short}`, letter: keys.get(id).letter, token: keys.get(id).token, values: window.map((check) => check.ranks.find((rank) => rank.page === id)?.rank ?? null) }));
  const all = lines.flatMap((line) => line.values).filter((value) => value !== null);
  const host = chartHost(180, `Rank of each of your pages for ${row.keyword} over the last ${row.days} days. ${lines.map((line) => `${line.name}: median ${row.now.pages.find((entry) => entry.page === line.id).median}`).join('. ')}`);
  const markers = row.days <= 30;
  disposeRank = mountChart(
    host,
    () => {
      const axes = charts.axisTheme();
      return {
        animation: false,
        grid: { left: 36, right: 28, top: 10, bottom: 24, outerBoundsMode: 'none' },
        xAxis: { type: 'category', data: labels, boundaryGap: false, ...axes.x },
        yAxis: { type: 'value', inverse: true, minInterval: 1, min: Math.max(1, Math.min(...all) - 2), max: Math.max(...all) + 2, ...axes.y },
        tooltip: charts.tooltipTheme((list) => list.map((param) => ({ color: param.color, name: param.seriesName, value: param.value === null || param.value === undefined ? 'not ranked' : `rank ${param.value}` }))),
        series: lines.map((line, position) => ({
          id: `line-${line.id}`,
          name: line.name,
          type: 'line',
          data: line.values,
          color: charts.token(line.token),
          showSymbol: markers,
          symbol: MARKER_SHAPES[position % MARKER_SHAPES.length],
          symbolSize: 6,
          connectNulls: false,
          // The letter at the end of each line names it directly, so the chart does not rely on color
          endLabel: { show: true, formatter: line.letter, color: charts.token('foreground'), fontWeight: 600, fontSize: 12 },
          lineStyle: { width: position === 0 ? 2.25 : 1.75, join: 'round' },
          emphasis: { focus: 'none' },
        })),
      };
    },
    { redrawOnResize: true },
  );
  return host;
}

/** The table alternative of the chart (20-accessibility): one row per check, one column per page. */
function rankTable(row, shown) {
  // The chart's table view (ChartFrame): the checks oldest first, one column per page, "No data" where it did not rank
  const window = row.series.checks.slice(DAYS - row.days);
  const keys = pageKeys(row.now);
  const node = el('table', 'w-full border-collapse type-table');
  node.append(el('caption', 'sr-only', 'Rank by page'));
  const headRow = el('tr', 'bg-surface-subtle');
  ['Check', ...shown.map((id) => `${keys.get(id).letter}: ${pageOf(id).path}`)].forEach((label) => {
    const th = el('th', 'h-row-compact px-4 text-left type-table-header', label);
    th.scope = 'col';
    headRow.append(th);
  });
  const head = el('thead');
  head.append(headRow);
  const body = el('tbody');
  window.forEach((check) => {
    const tr = el('tr', 'border-t border-border-subtle');
    const when = el('th', 'h-row-compact px-4 text-left font-normal whitespace-nowrap text-foreground-secondary', dateOf(check.d));
    when.scope = 'row';
    tr.append(when);
    shown.forEach((id) => {
      const rank = check.readable ? check.ranks.find((entry) => entry.page === id)?.rank : undefined;
      tr.append(el('td', 'h-row-compact px-4 text-left num', rank === undefined ? 'No data' : String(rank)));
    });
    body.append(tr);
  });
  node.append(head, body);
  const scroll = el('div', 'max-h-70 overflow-auto rounded-lg border border-border-subtle outline-none focus-visible:focus-ring');
  scroll.tabIndex = 0;
  scroll.append(node);
  const wrap = el('div', 'relative min-h-0 flex-1');
  wrap.append(scroll);
  return wrap;
}

const CAUSES = (row) => {
  const { now } = row;
  const other = now.pages.find((entry) => entry.page !== now.primary && entry.ranked >= 3);
  const list = [];
  if (other) {
    const overlap = titleOverlap(now.primary, other.page);
    if (overlap >= 0.3) list.push(`The titles share ${pct0(overlap)} of their words: ${pageOf(now.primary).title} and ${pageOf(other.page).title}.`);
    const [a, b] = [pageOf(now.primary).path, pageOf(other.page).path];
    const [sa, sb] = [a.split('/')[1] ?? '', b.split('/')[1] ?? ''];
    list.push(sa === sb ? `Same section of the site: both pages are under /${sa}, so they may answer the same question and leave Google no clear choice.` : `Different sections of the site, /${sa} and /${sb}. The address is the only page type we have, so check which one the searcher wants.`);
  }
  if (row.onTarget === false) list.push(`The target page is ${pageOf(row.target).path}, but ${pageOf(now.current).path} ranks.`);
  if (now.verdict === 'co_ranking') list.push('Two pages in the top 20 can be fine: each may win a different searcher.');
  list.push('Internal links and anchor text may point several pages at the same phrase. Check the links to each page.');
  return list;
};

const LEGEND_SHAPES = ['M4 0a4 4 0 1 0 0 8a4 4 0 1 0 0-8z', 'M0 0h8v8H0z', 'M4 0L8 8H0z', 'M4 0L8 4L4 8L0 4z'];

/** The Rank by page card: the app's ChartFrame (inspector variant) with series legend and the table switch. */
function rankCard(row, shown, keys) {
  const root = el('section', 'rounded-lg border border-border bg-surface px-4 pt-3 pb-4');
  const frame = el('section', 'flex h-full flex-col gap-3 py-1');
  const top = el('div', 'flex flex-wrap items-center gap-x-4 gap-y-2');
  const title = el('div', 'flex min-w-0 shrink grow basis-56 flex-col');
  const heading = el('div', 'flex items-center gap-2');
  heading.append(el('h3', 'type-subsection-title', 'Rank by page'));
  const meta = el('div', 'flex flex-wrap items-center gap-x-2');
  meta.append(el('p', 'type-meta', 'Lower is better'));
  title.append(heading, meta);
  const legend = el('ul', 'flex flex-wrap items-center gap-3');
  legend.setAttribute('aria-label', 'Series in Rank by page');
  shown.forEach((id, index) => {
    const item = el('li');
    const label = el('span', 'inline-flex items-center gap-1.5 type-label text-foreground');
    label.innerHTML = `<svg aria-hidden="true" viewBox="0 0 8 8" width="8" height="8" fill="var(--${keys.get(id).token})" class="shrink-0"><path d="${LEGEND_SHAPES[index % LEGEND_SHAPES.length]}"></path></svg>`;
    label.append(`${keys.get(id).letter}: ${pageOf(id).path}`);
    item.append(label);
    legend.append(item);
  });
  const group = el('div', 'flex items-center gap-1');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Rank by page view');
  const toggle = tableToggle(() => {
    asTable = !asTable;
    fillEvidence(row);
    return asTable;
  });
  toggle.setAttribute('aria-pressed', String(asTable));
  group.append(toggle);
  top.append(title, legend, group);
  frame.append(top, asTable ? rankTable(row, shown) : rankChart(row, shown));
  root.append(frame);
  return root;
}

function fillEvidence(row) {
  const { now } = row;
  const summary = el('dl', 'grid grid-cols-3 gap-3');
  summary.append(
    kv('Rank gap', now.penalty > 0 ? `+${formatInteger(now.penalty)}` : 'Not known', 'Places lower the keyword ranks when another page, not the page to compare with, is the ranking page.'),
    kv('Switches', formatInteger(now.events.length), `Confirmed switches in the last ${row.days} days.${now.flickers > 0 ? ` ${plural(now.flickers, 'one-check change', 'one-check changes')} ${now.flickers === 1 ? 'was' : 'were'} not counted.` : ''}`),
    kv('Together', now.coRate > 0 ? pct0(now.coRate) : 'Not known', 'Share of checks with two of your pages in the top 20.'),
  );
  const line = noVerdictLine(row);
  const body = el('div', 'flex flex-col gap-3');
  body.append(line === null ? summary : el('p', 'type-body text-foreground', line));
  const about = `${VERDICTS[now.verdict].what} This is evidence of competition between your pages, not proof of cause.`;
  const blocks = [
    section({ title: 'What the checks show', icon: 'file-search', meta: plural(now.rankedChecks, 'ranked check'), action: infoTip('About this evidence', about), body }),
    section({ title: 'Your pages for this keyword', icon: 'layers', meta: plural(keyRows(row).length, 'page'), body: pagesTable(row), flush: true }),
  ];

  const keys = pageKeys(now);
  const shown = [...keys.keys()].filter((id) => now.pages.find((entry) => entry.page === id).ranked >= 3).slice(0, 4);
  disposeRank?.();
  disposeRank = null;
  if (shown.length > 0) blocks.push(rankCard(row, shown, keys));

  const causes = el('ul', 'flex flex-col gap-2');
  CAUSES(row).forEach((text) => {
    const item = el('li', 'flex gap-2 type-body text-foreground');
    item.append(icon('circle-help', 'size-icon-sm mt-0.5 shrink-0 text-foreground-tertiary'), el('span', '', text));
    causes.append(item);
  });
  blocks.push(section({ title: 'Possible causes to check', icon: 'list-checks', action: infoTip('About the possible causes', 'Hypotheses, not findings'), body: causes }));
  panel('canni-evidence').replaceChildren(...blocks);
}

// -------------------------------------------------------------------------------------------------
// The pages table of the Evidence tab

/** The pages of the keyword, each with its letter and color. */
const keyRows = (row) => [...pageKeys(row.now).keys()];

/**
 * Sample Search Console numbers for each page of a keyword. The real app needs Search Console data by query and
 * page first (docs/18), so these are drawn from the page's share of checks, its median rank and the keyword's volume.
 */
function searchNumbers(row) {
  const entries = keyRows(row).map((id) => {
    const entry = row.now.pages.find((item) => item.page === id);
    const impressions = Math.round(row.volume * 8 * (row.days / 30) * (0.04 + entry.share * 0.5) * (row.device === 'mobile' ? 1.1 : 0.9));
    const rate = entry.median === null ? 0 : Math.min(0.32, 0.31 / entry.median ** 0.85);
    return { id, impressions, clicks: Math.round(impressions * rate), position: entry.median === null ? null : entry.median + 0.4 };
  });
  const impressions = entries.reduce((total, entry) => total + entry.impressions, 0);
  const clicks = entries.reduce((total, entry) => total + entry.clicks, 0);
  return new Map(entries.map((entry) => [entry.id, { ...entry, impressionShare: impressions === 0 ? 0 : entry.impressions / impressions, clickShare: clicks === 0 ? 0 : entry.clicks / clicks }]));
}

const HEAD = 'px-2 py-2 text-right font-normal type-label whitespace-nowrap text-foreground-tertiary';

/**
 * One row per page: its address, then impressions, their share, clicks, their share and the average position from
 * Search Console, then the one write the drawer makes (set the target page). It scrolls sideways when the drawer is
 * narrow, with the address and the button kept in view. The two links that go on from the finding sit under it.
 */
function pagesTable(row) {
  const keys = pageKeys(row.now);
  const numbers = searchNumbers(row);
  const rows = keyRows(row).map((id) => {
    const entry = row.now.pages.find((item) => item.page === id);
    const info = pageOf(id);
    const stats = numbers.get(id);
    const tr = el('tr', 'border-t border-border-subtle first:border-t-0');
    const name = el('th', 'sticky left-0 z-10 bg-surface px-2 py-3 text-left font-normal align-middle');
    name.scope = 'row';
    const cell = el('span', 'flex min-w-36 items-start gap-2');
    const link = el('a', `inline-flex items-start gap-1 self-start rounded-sm break-all text-link hover:underline focus-visible:focus-ring ${id === row.now.primary ? 'type-body-strong' : ''}`);
    link.href = `https://${OWN_DOMAIN}${info.path}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', `${info.path}, opens the page in a new tab`);
    link.append(el('span', '', info.path), icon('external-link', 'size-icon-xs mt-1 shrink-0'));
    const text = el('span', 'flex min-w-0 flex-col gap-1');
    text.append(link);
    if (id === row.now.primary || row.now.groupedPages.includes(id)) {
      const badges = el('span', 'flex flex-wrap gap-1');
      if (id === row.now.primary) badges.append(el('span', NEUTRAL_BADGE, 'Best page'));
      if (row.now.groupedPages.includes(id)) badges.append(el('span', NEUTRAL_BADGE, 'Sub-result'));
      text.append(badges);
    }
    cell.append(page.pageMark(keys.get(id).letter, keys.get(id).token), el('span', 'sr-only', `Page ${keys.get(id).letter}: `), text);
    name.append(cell);
    const number = (value) => el('td', 'px-2 py-3 num text-right align-middle whitespace-nowrap text-foreground', value);
    const target = el('td', 'sticky right-0 z-10 bg-surface px-2 py-3 text-right align-middle whitespace-nowrap');
    // One small icon button: filled when this page is the target (press to clear), plain when it is not (press to set)
    const isTarget = id === row.target;
    const button = el('button', `inline-flex size-6 items-center justify-center rounded-md focus-visible:focus-ring ${isTarget ? 'border border-border bg-surface-subtle text-primary-text' : 'text-foreground-secondary hover:bg-surface-hover hover:text-foreground'}`);
    button.type = 'button';
    button.append(icon('target', 'size-icon-sm'));
    button.setAttribute('aria-label', isTarget ? `Clear target page, now ${info.path}` : `Set ${info.path} as target page`);
    button.dataset.tip = isTarget ? 'Target page' : 'Set as target page';
    button.dataset.previewNote = isTarget ? 'Clearing the target page' : 'Setting a target page';
    target.append(button);
    tr.append(name, number(formatInteger(stats.impressions)), number(pct0(stats.impressionShare)), number(formatInteger(stats.clicks)), number(pct0(stats.clickShare)), number(stats.position === null || entry.ranked === 0 ? 'Not known' : stats.position.toFixed(1)), target);
    return tr;
  });
  if (rows.length === 0) return emptyBody('No page ranks', 'None of your pages was in the top 100 in this period.');
  const head = el('tr', 'border-b border-border-subtle');
  [['URL', 'sticky left-0 z-10 bg-surface !text-left'], ['Impressions', 'w-px'], ['Impr. share', 'w-px'], ['Clicks', 'w-px'], ['Click share', 'w-px'], ['Avg position', 'w-px'], ['Target', 'sticky right-0 z-10 w-px bg-surface']].forEach(([label, className]) => {
    const th = el('th', `${HEAD} ${className}`, label);
    th.scope = 'col';
    head.append(th);
  });
  const node = el('table', 'w-full min-w-[44rem] border-collapse type-table');
  const thead = el('thead');
  thead.append(head);
  const tbody = el('tbody');
  tbody.append(...rows);
  node.append(thead, tbody);
  const scroller = el('div', 'overflow-x-auto');
  scroller.append(node);
  const links = el('div', 'flex flex-col gap-2 border-t border-border-subtle px-4 py-3');
  links.append(el('p', 'type-meta', `Search Console, ${dateOf(DAYS - row.days)} to ${dateOf(DAYS - 1)}. Shares are among these pages. A search that shows two of them counts for each, so the rows do not add up to the keyword's total.`));
  const actions = el('div', 'flex flex-wrap items-center gap-x-4 gap-y-2');
  [['git-merge', 'Plan a merge or redirect', 'Opens Internal links on the links between the two pages.', 'Planning a merge'], ['scan-search', 'Open the SERP snapshot', 'Opens the keyword on the Keywords page, on its SERP snapshots.', 'Opening the SERP']].forEach(([name, label, tip, note]) => {
    const button = el('button', 'inline-flex items-center gap-1.5 rounded-sm type-body text-link hover:underline focus-visible:focus-ring');
    button.type = 'button';
    button.dataset.tip = tip;
    button.dataset.previewNote = note;
    button.append(icon(name, 'size-icon-sm'), el('span', '', label));
    actions.append(button);
  });
  links.append(actions);
  return [scroller, links];
}

// -------------------------------------------------------------------------------------------------
// Notes

/** What the team wrote about the keyword, newest first; the same box and list as the page drawer's Notes tab. */
function fillNotes(row) {
  const subject = keywordNotesSubject(row.keyword);
  const blocks = notesTab(subject, {
    redraw: (key) => {
      fillNotes(row);
      panel('canni-notes').querySelector(`[data-restore="${key}"]`)?.focus();
    },
    // A page named in a note opens its live address, since the page drawer belongs to Internal links
    openPage: (id) => {
      const target = activePages().find((entry) => entry.id === id);
      if (target) window.open(`https://${OWN_DOMAIN}${target.path}`, '_blank', 'noopener');
    },
    goToCheck: () => {},
  });
  panel('canni-notes').replaceChildren(...blocks);
  const tab = ui.$('[data-tab="canni-notes"]', inspector);
  const count = noteCount(subject);
  tab.replaceChildren('Notes');
  if (count > 0) {
    const badge = el('span', 'ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-sm bg-neutral-subtle px-1 type-label num text-neutral-text', String(count));
    badge.setAttribute('aria-hidden', 'true');
    tab.append(badge, el('span', 'sr-only', `, ${plural(count, 'note')}`));
  }
}

// -------------------------------------------------------------------------------------------------
// Timeline

function fillTimeline(row) {
  const { now } = row;
  const window = row.series.checks.slice(DAYS - row.days);
  const keys = pageKeys(now);
  const shown = [...keys.keys()].filter((id) => now.pages.find((entry) => entry.page === id).ranked >= 1);
  const lanes = el('div', 'flex flex-col gap-1.5');
  // The lanes are a picture; the list of switches below is their text, and this says what the picture holds
  lanes.setAttribute('role', 'img');
  lanes.setAttribute('aria-label', `Ranking page on each of the last ${window.length} checks. ${shown.map((id) => `Page ${keys.get(id).letter}, ${pageOf(id).short}: ranking page on ${now.pages.find((entry) => entry.page === id).best} checks`).join('. ')}. The switches are listed below`);
  shown.forEach((id) => {
    const line = el('div', 'grid grid-cols-[120px_minmax(0,1fr)] items-center gap-2');
    const name = el('span', 'flex min-w-0 items-center gap-1.5 type-meta text-foreground');
    name.append(page.pageMark(keys.get(id).letter, keys.get(id).token), el('span', 'truncate', pageOf(id).short));
    name.dataset.tip = pageOf(id).path;
    const cells = el('span', 'flex h-4 items-stretch gap-px');
    window.forEach((check) => {
      const cell = el('span', 'min-w-px flex-1 rounded-xs bg-surface-subtle');
      const ranked = check.ranks.find((rank) => rank.page === id);
      const best = check.best?.page === id;
      if (!check.readable) cell.classList.add('border', 'border-border-strong');
      else if (ranked) {
        cell.style.background = `var(--${keys.get(id).token})`;
        if (!best) cell.style.opacity = '0.4';
      }
      cell.dataset.tip = !check.readable ? `${dateOf(check.d)}: result address hidden, not read` : ranked ? `${dateOf(check.d)}: rank ${ranked.rank}${best ? ', the ranking page' : ', ranked beside the ranking page'}` : `${dateOf(check.d)}: not in the top 100`;
      cells.append(cell);
    });
    line.append(name, cells);
    lanes.append(line);
  });
  const axis = el('div', 'grid grid-cols-[120px_minmax(0,1fr)] gap-2');
  const ticks = el('span', 'flex justify-between type-meta');
  ticks.append(el('span', '', dateOf(window[0].d)), el('span', '', dateOf(window[Math.floor(window.length / 2)].d)), el('span', '', dateOf(window[window.length - 1].d)));
  axis.append(el('span'), ticks);
  const legend = el('p', 'type-meta', 'Full color: the ranking page. Faded: ranked beside it. Outlined: the result address was hidden, so the check names no page.');
  const body = el('div', 'flex flex-col gap-2');
  body.append(lanes, axis, legend);

  // The table of inspector-timeline.tsx (SwitchTable): newest first, the two pages stacked, then rank, held and type
  const line = (id, strong) => {
    const wrap = el('span', 'inline-flex min-w-0 items-start gap-1.5');
    wrap.append(page.pageMark(keys.get(id).letter, keys.get(id).token), el('span', 'sr-only', `Page ${keys.get(id).letter}`), el('span', `wrap-anywhere ${strong ? 'type-body-strong text-foreground' : 'text-foreground-secondary'}`, pageOf(id).path));
    return wrap;
  };
  const td = (className, ...children) => {
    const node = el('td', className);
    node.append(...children);
    return node;
  };
  const rows = [...now.events].reverse().map((event) => {
    const tr = el('tr', 'border-t border-border-subtle align-top');
    const change = el('span', 'flex flex-col gap-0.5');
    const to = el('span', 'flex items-center gap-1.5');
    to.append(icon('chevron-right', 'size-icon-sm shrink-0 text-foreground-tertiary'), el('span', 'sr-only', 'changed to'), line(event.to, true));
    change.append(line(event.from, false), to);
    const type = el('span', NEUTRAL_BADGE, event.revert ? 'Flip-flop' : 'Moved');
    tr.append(
      td('py-2 pr-2 pl-4 whitespace-nowrap text-foreground-secondary', dateOf(event.d)),
      td('min-w-0 px-2 py-2', change),
      td('px-2 py-2 num whitespace-nowrap text-foreground-secondary', `${event.before} to ${event.after}`),
      td('px-2 py-2 num whitespace-nowrap text-foreground-secondary', plural(event.held, 'day')),
      td('py-2 pr-4 pl-2', type),
    );
    return tr;
  });
  const switchTable = () => {
    const node = el('table', 'w-full type-table');
    node.append(el('caption', 'sr-only', 'Confirmed switches of the ranking page'));
    const headRow = el('tr', 'border-t border-border-subtle bg-surface-subtle');
    ['When', 'Switch', 'Rank', 'Held', 'Type'].forEach((label) => {
      const th = el('th', 'px-2 py-2 text-left font-normal type-label text-foreground-tertiary first:pl-4 last:pr-4', label);
      th.scope = 'col';
      headRow.append(th);
    });
    const head = el('thead');
    head.append(headRow);
    const body = el('tbody');
    body.append(...rows);
    node.append(head, body);
    return node;
  };
  const switches =
    rows.length === 0
      ? emptyBody('No confirmed switch', now.flickers > 0 ? `${plural(now.flickers, 'one-check change')} did not hold, so it is not counted.` : 'The ranking page did not change in this period.')
      : switchTable();
  panel('canni-timeline').replaceChildren(
    section({ title: 'Ranking page by day', icon: 'history', meta: plural(window.length, 'check'), body }),
    section({ title: 'Switches', icon: 'list-ordered', meta: plural(now.events.length, 'confirmed switch', 'confirmed switches'), body: switches, flush: rows.length > 0 }),
  );
}

// -------------------------------------------------------------------------------------------------
// Registration and entry points

function fill(id) {
  const row = rowOf(id);
  if (!row) return;
  disposeRank?.();
  disposeRank = null;
  const full = { ...row, days: page.scope().days };
  header(full);
  fillEvidence(full);
  fillTimeline(full);
  fillNotes(full);
}

/** Opens the keyword drawer, on the Evidence tab unless another one is asked for. */
export function openCannibalizationKeyword(id, opener, tab) {
  ui.openInspector(id, opener, 'cann-keyword');
  if (tab) ui.selectInspectorTab(tab);
}

/** Fills an open drawer again after the page drew, so its numbers follow the scope. */
export function refreshCannibalizationInspector() {
  const open = ui.inspectorState();
  if (!open.open || open.type !== 'cann-keyword') return;
  if (rowOf(open.id)) fill(open.id);
  else ui.closeInspector(true);
}

export function initCannibalizationInspector(options) {
  page = options;
  ui.registerInspectorType('cann-keyword', {
    noun: 'keyword',
    back: 'Cannibalization',
    // Wide enough for the pages table and its Search Console columns; every drawer can be dragged wider or narrower
    width: 800,
    defaultTab: 'canni-evidence',
    has: (id) => Boolean(rowOf(id)),
    fill,
    order: () => page.order(),
  });
}
