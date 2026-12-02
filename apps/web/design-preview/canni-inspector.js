/* global window */
/**
 * The keyword drawer of the Cannibalization page, in the right inspector (440 px, inspect=cann-keyword:<id>). Its tab
 * list and empty panels are in index.html, because interactions.js wires inspector tabs once at load.
 *
 * - Evidence: what the detector found in a sentence, the three figures behind it, one line per page of the rank over
 *   time (the chart that shows both co-ranking and switching), the causes worth checking (hypotheses, said so) and the options.
 * - Timeline: which page ranked on each check, one lane per page, and the confirmed switches.
 * - Pages: each of your pages for the keyword with how often it ranked, its median rank and the target mark.
 *
 * It reads the scope of the page behind it, so its numbers match the table, and fills again when the scope changes.
 */
import { formatInteger, formatPercent } from './vendor/format/number.js';
import { DAYS, MIN_CHECKS, OWN_DOMAIN, VERDICTS, dateOf, pageKeys, pageOf, titleOverlap } from './canni-data.js';
import { NEUTRAL_BADGE, cardFrame, el, emptyBody, icon } from './aiov-parts.js';
import { MARKER_SHAPES, chartHost, mountChart } from './aiov-charts.js';

const ui = window.PreviewUI;
const charts = window.PreviewCharts;
const inspector = ui.$('#inspector');
const panel = (name) => ui.$(`[data-panel="${name}"]`, inspector);
const pct0 = (ratio) => formatPercent(ratio, { decimals: 0 });
const plural = (n, one, many = `${one}s`) => `${formatInteger(n)} ${n === 1 ? one : many}`;

let page = null;
let disposeRank = null;
let asTable = false;

const SMALL_BUTTON = 'h-control-sm px-2 rounded-md border border-border bg-surface inline-flex items-center gap-1.5 whitespace-nowrap type-body-strong text-foreground hover:bg-surface-hover focus-visible:focus-ring';

function rowOf(id) {
  return page.rows().find((row) => row.id === id);
}

/** A small table of the inspector (Compact rows, 12 section 6). */
function table(heads, rows) {
  const node = el('table', 'w-full table-fixed type-table');
  const headRow = el('tr', 'border-t border-border-subtle bg-surface-subtle h-row-compact');
  heads.forEach(({ label, className = '' }) => {
    const th = el('th', `px-2 first:pl-4 last:pr-4 text-left font-normal type-label whitespace-nowrap ${className}`, label);
    th.scope = 'col';
    headRow.append(th);
  });
  const head = el('thead');
  head.append(headRow);
  const body = el('tbody');
  body.append(...rows);
  node.append(head, body);
  return node;
}

function kv(label, value, tip) {
  const item = el('div', 'flex min-w-0 flex-col');
  item.append(el('dt', 'type-label text-foreground-tertiary', label), el('dd', 'num type-body-strong text-foreground', value));
  if (tip) item.dataset.tip = tip;
  return item;
}

/** The finding as one plain sentence, from the numbers in the table: it says what was seen and never why. */
function sentenceOf(row) {
  const { now } = row;
  const path = (id) => pageOf(id).short;
  const other = now.pages.find((entry) => entry.page !== now.primary && entry.ranked >= 3);
  if (now.verdict === 'unranked') return `None of your pages was in the top 100 in the last ${row.days} days.`;
  if (now.verdict === 'insufficient') return `Only ${plural(now.rankedChecks, 'check')} in this period ranked the keyword, and ${MIN_CHECKS} are needed before the detector says anything.`;
  if (now.verdict === 'likely') {
    return `${path(now.primary)} and ${path(other.page)} took turns as the ranking page ${plural(now.events.length, 'time')}. When ${path(other.page)} ranked, the keyword sat ${plural(now.penalty, 'place')} lower.`;
  }
  if (now.verdict === 'co_ranking') {
    const [first, second] = [...now.pages].sort((a, b) => b.ranked - a.ranked);
    return `${path(first.page)} (median ${first.median}) and ${path(second.page)} (median ${second.median}) were both in the top 20 on ${pct0(now.coRate)} of checks.`;
  }
  if (now.verdict === 'unstable') return `The ranking page changed ${plural(now.events.length, 'time')} and the rank held, so the keyword did not get worse for it.`;
  return now.events.length > 0 ? `${path(now.current)} ranks. The ranking page changed ${plural(now.events.length, 'time')} in this period, which is not enough to call it a conflict.` : `${path(now.current)} is the only page that ranks, and it has not changed.`;
}

function header(row) {
  const at = page.order().indexOf(row.id);
  ui.$('#inspector-title').textContent = row.keyword;
  ui.$('[data-inspector-badges]', inspector).replaceChildren(page.verdictBadge(row.now.verdict), ui.badge(row.device === 'desktop' ? 'Desktop' : 'Mobile'), ui.badge(`Last ${row.days} days`));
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
  const host = chartHost(188, `Rank of each of your pages for ${row.keyword} over the last ${row.days} days. ${lines.map((line) => `${line.name}: median ${row.now.pages.find((entry) => entry.page === line.id).median}`).join('. ')}`);
  const markers = row.days <= 30;
  disposeRank = mountChart(
    host,
    () => {
      const axes = charts.axisTheme();
      return {
        animation: false,
        grid: { left: 36, right: 30, top: 10, bottom: 24, outerBoundsMode: 'none' },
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
  const window = [...row.series.checks.slice(DAYS - row.days)].reverse();
  const heads = [{ label: 'Check', className: 'w-24' }, ...shown.map((id) => ({ label: `${pageKeys(row.now).get(id).letter} ${pageOf(id).short}` }))];
  const rows = window.map((check) => {
    const tr = el('tr', 'h-row-compact border-t border-border-subtle');
    tr.append(el('td', 'pl-4 pr-2 text-foreground-secondary', dateOf(check.d)));
    shown.forEach((id) => tr.append(el('td', 'px-2 num text-foreground', check.readable ? String(check.ranks.find((rank) => rank.page === id)?.rank ?? 'n/a') : 'hidden')));
    return tr;
  });
  const wrap = el('div', 'max-h-64 overflow-y-auto');
  wrap.append(table(heads, rows));
  return wrap;
}

const CAUSES = (row) => {
  const { now } = row;
  const other = now.pages.find((entry) => entry.page !== now.primary && entry.ranked >= 3);
  const list = [];
  if (other) {
    const overlap = titleOverlap(now.primary, other.page);
    if (overlap >= 0.3) list.push(`The titles share ${pct0(overlap)} of their words: ${pageOf(now.primary).title} and ${pageOf(other.page).title}.`);
    const [a, b] = [pageOf(now.primary).kind, pageOf(other.page).kind];
    list.push(a === b ? `Both are ${a === 'article' ? 'articles' : 'service pages'} about the same topic, so Google has no clear choice.` : 'A guide and a service page answer the same keyword. Check which one the searcher wants.');
  }
  if (row.onTarget === false) list.push(`The target page is ${pageOf(row.target).path}, but ${pageOf(now.current).path} ranks.`);
  if (now.verdict === 'co_ranking') list.push('Two pages in the top 20 can be fine: a guide beside a service page can each win a different searcher.');
  list.push('Internal links and anchor text may point several pages at the same phrase. Check the links to each page.');
  return list;
};

function fillEvidence(row) {
  const { now } = row;
  const summary = el('dl', 'grid grid-cols-3 gap-3');
  summary.append(
    kv('Rank gap', now.penalty > 0 ? `+${formatInteger(now.penalty)}` : 'n/a', 'Places lower the keyword ranks when another page, not the page to compare with, is the ranking page'),
    kv('Switches', formatInteger(now.events.length), `Confirmed switches in the last ${row.days} days. ${plural(now.flickers, 'one-check change')} not counted`),
    kv('Together', now.coRate > 0 ? pct0(now.coRate) : 'n/a', 'Share of checks with two of your pages in the top 20'),
  );
  const sentence = el('p', 'type-body text-foreground', sentenceOf({ ...row, days: row.days }));
  const note = el('p', 'type-meta', `${VERDICTS[now.verdict].what} This is evidence of competition between your pages, not proof of cause.`);
  const body = el('div', 'flex flex-col gap-3');
  body.append(sentence, summary, note);
  const blocks = [cardFrame({ key: 'canni.evidence', title: 'What the checks show', meta: `${plural(now.rankedChecks, 'ranked check')}`, body })];

  const keys = pageKeys(now);
  const shown = [...keys.keys()].filter((id) => now.pages.find((entry) => entry.page === id).ranked >= 3).slice(0, 4);
  if (shown.length > 0) {
    const legend = el('ul', 'flex flex-wrap gap-x-4 gap-y-1.5 pb-2');
    shown.forEach((id) => {
      const item = el('li', 'inline-flex min-w-0 items-center gap-1.5 type-meta text-foreground');
      item.append(page.pageMark(keys.get(id).letter, keys.get(id).token), el('span', 'sr-only', `Page ${keys.get(id).letter}: `), el('span', 'truncate', pageOf(id).short));
      item.dataset.tip = pageOf(id).path;
      legend.append(item);
    });
    // Chart and Table are two buttons of one group, so each keeps its name and says which is on
    const toggle = el('div', 'inline-flex rounded-md border border-border bg-surface p-0.5');
    toggle.setAttribute('role', 'group');
    toggle.setAttribute('aria-label', 'Show as');
    [['Chart', false], ['Table', true]].forEach(([label, table]) => {
      const on = asTable === table;
      const button = el('button', `h-6 px-2 rounded-sm whitespace-nowrap focus-visible:focus-ring ${on ? 'bg-primary-subtle text-primary-text type-body-strong' : 'type-body text-foreground-secondary hover:bg-surface-hover hover:text-foreground'}`, label);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(on));
      button.addEventListener('click', () => {
        asTable = table;
        fillEvidence(row);
      });
      toggle.append(button);
    });
    disposeRank?.();
    disposeRank = null;
    const chartBody = asTable ? [rankTable(row, shown)] : [legend, rankChart(row, shown)];
    blocks.push(cardFrame({ key: 'canni.rank', title: 'Rank by page', meta: 'lower is better', tools: [toggle], body: chartBody, flush: asTable }));
  }

  const causes = el('ul', 'flex flex-col gap-2');
  CAUSES(row).forEach((text) => {
    const item = el('li', 'flex gap-2 type-body text-foreground');
    item.append(icon('circle-help', 'size-icon-sm mt-0.5 shrink-0 text-foreground-tertiary'), el('span', '', text));
    causes.append(item);
  });
  blocks.push(cardFrame({ key: 'canni.causes', title: 'Possible causes to check', meta: 'hypotheses, not findings', body: causes }));

  const options = el('div', 'flex flex-wrap gap-2');
  [['target', 'Set the target page', 'Setting a target page'], ['copy', 'Plan a merge or redirect', 'Planning a merge'], ['search', 'Open the SERP', 'Opening the SERP']].forEach(([name, label, note]) => {
    const button = el('button', SMALL_BUTTON);
    button.type = 'button';
    button.dataset.previewNote = note;
    button.append(icon(name === 'copy' ? 'copy' : name, 'size-icon-sm'), el('span', '', label));
    options.append(button);
  });
  blocks.push(cardFrame({ key: 'canni.options', title: 'Options', meta: 'you decide, nothing changes by itself', body: options }));
  panel('canni-evidence').replaceChildren(...blocks);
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
      const cell = el('span', 'min-w-px flex-1 rounded-[1px] bg-surface-subtle');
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

  const rows = now.events.map((event) => {
    const tr = el('tr', 'min-h-8 border-t border-border-subtle');
    const change = el('span', 'flex min-w-0 items-center gap-1.5');
    change.append(page.pageMark(keys.get(event.from).letter, keys.get(event.from).token), el('span', 'sr-only', `Page ${keys.get(event.from).letter}, `), el('span', 'truncate text-foreground-secondary', pageOf(event.from).short), icon('chevron-right', 'size-icon-sm shrink-0 text-foreground-tertiary'), el('span', 'sr-only', 'changed to'), page.pageMark(keys.get(event.to).letter, keys.get(event.to).token), el('span', 'sr-only', `page ${keys.get(event.to).letter}, `), el('span', 'truncate text-foreground', pageOf(event.to).short));
    const when = el('td', 'pl-4 pr-2 text-foreground-secondary whitespace-nowrap', dateOf(event.d));
    const middle = el('td', 'px-2 min-w-0');
    middle.append(change);
    const type = el('td', 'px-2 pr-4');
    type.append(el('span', NEUTRAL_BADGE, event.revert ? 'Flip-flop' : 'Moved'));
    tr.append(when, middle, el('td', 'px-2 num text-foreground-secondary whitespace-nowrap', `${event.before} to ${event.after}`), type);
    return tr;
  });
  const switches =
    rows.length === 0
      ? emptyBody('No confirmed switch', now.flickers > 0 ? `${plural(now.flickers, 'one-check change')} did not hold, so it is not counted.` : 'The ranking page did not change in this period.')
      : table([{ label: 'When', className: 'w-20' }, { label: 'Switch' }, { label: 'Rank', className: 'w-20' }, { label: 'Type', className: 'w-24' }], rows);
  panel('canni-timeline').replaceChildren(
    cardFrame({ key: 'canni.lanes', title: 'Ranking page by day', meta: plural(window.length, 'check'), body }),
    cardFrame({ key: 'canni.switches', title: 'Switches', meta: `${plural(now.events.length, 'confirmed switch', 'confirmed switches')}`, body: switches, flush: rows.length > 0 }),
  );
}

// -------------------------------------------------------------------------------------------------
// Pages

function fillPages(row) {
  const { now } = row;
  const keys = pageKeys(now);
  const rows = [...keys.keys()].map((id) => {
    const entry = now.pages.find((item) => item.page === id);
    const info = pageOf(id);
    const tr = el('tr', 'border-t border-border-subtle align-top');
    const name = el('td', 'pl-4 pr-2 py-2 min-w-0');
    const line = el('span', 'flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1');
    line.append(page.pageMark(keys.get(id).letter, keys.get(id).token), el('span', 'sr-only', `Page ${keys.get(id).letter}: `), el('span', `${id === now.primary ? 'type-body-strong' : ''} text-foreground`, info.short));
    if (id === row.target) {
      const target = el('span', `${NEUTRAL_BADGE} gap-1`);
      target.append(icon('target', 'size-icon-sm'), el('span', '', 'Target page'));
      line.append(target);
    }
    if (now.groupedPages.includes(id)) line.append(el('span', NEUTRAL_BADGE, 'Sub-result'));
    // The address is shown whole, wrapped rather than cut, and opens the live page
    const link = el('a', 'mt-1 inline-flex items-start gap-1 type-meta text-link hover:underline break-all rounded-sm focus-visible:focus-ring');
    link.href = `https://${OWN_DOMAIN}${info.path}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', `${info.path}, opens the page in a new tab`);
    link.append(el('span', '', info.path), icon('external-link', 'size-icon-xs mt-0.5 shrink-0'));
    name.append(line, el('span', 'block'), link);
    const cells = [name, el('td', 'px-2 py-2 num text-foreground', pct0(entry.share)), el('td', 'px-2 py-2 num text-foreground-secondary', formatInteger(entry.best)), el('td', 'px-2 py-2 pr-4 num text-foreground', entry.median === null ? 'n/a' : formatInteger(entry.median))];
    tr.append(...cells);
    return tr;
  });
  const heads = [{ label: 'Page' }, { label: 'Ranked', className: 'w-16' }, { label: 'First', className: 'w-14' }, { label: 'Median', className: 'w-16' }];
  const body = rows.length === 0 ? emptyBody('No page ranks', 'None of your pages was in the top 100 in this period.') : table(heads, rows);
  const note = el('p', 'px-4 py-3 border-t border-border-subtle type-meta', 'Ranked: share of checks the page was in the top 100. First: how often it was the ranking page. A sub-result sits under another result at the same rank and is not a second result.');
  panel('canni-pages').replaceChildren(cardFrame({ key: 'canni.pages', title: 'Your pages for this keyword', meta: plural(rows.length, 'page'), body: [body, ...(rows.length > 0 ? [note] : [])], flush: true }));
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
  fillPages(full);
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
    width: 440,
    defaultTab: 'canni-evidence',
    has: (id) => Boolean(rowOf(id)),
    fill,
    order: () => page.order(),
  });
}
