/* global document, window, navigator */
/**
 * The drawers of the grouped Rankings mock, built as the app builds them (features/rankings/keyword-inspector and
 * grouped/group-inspector, components/app/inspector): a floating card with the title, its scope badges, Check now and
 * the position in the list, then the Overview tab of cards for a keyword (the metrics, the rank history, the volume by
 * month and competitors) or the figures and the keywords of a group.
 * It opens from a row, closes with Escape and steps through the keywords of the table in its order.
 */
import { UNGROUPED, archiveKeywords, deleteKeywords, groupNames, moveKeywords, recheck, series, store } from './kw-grouped-data.js';
import { icon, popover, toast } from './perf-ui.js';
import { confirmDialog } from './kw-dialog.js';
import { el, NEUTRAL_BADGE } from './prompts-parts.js';
import { listRow } from './prompts-extra-cells.js';
import { noteCount, notesTab } from './il-notes.js';
import { keywordNotesSubject, noteBadge, openSitePage } from './notes-samples.js';
import { chartHost, mountChart } from './aiov-charts.js';
import { addScope, derived, groupOf, isRank, measures, monthly, plural, rankedBrands, refresh, shown, state, volumeText } from './kw-grouped-model.js';
import { GHOST, ICON_SM, LINK, PRIMARY, SECONDARY, SIZE_SM, button, rankCell } from './kw-grouped-cells.js';
import { openAdd, openRename, openTracking, confirmDeleteGroup } from './kw-grouped-dialogs.js';

let host = null;
let disposers = [];

export function closeDrawer() {
  state.open = null;
  disposers.forEach((dispose) => dispose());
  disposers = [];
  host?.remove();
  host = null;
}

/** The tab of the keyword drawer that is shown: it stays across a redraw, and a keyword opens on Overview. */
let keywordTab = 'overview';

export function openKeyword(id) {
  if (state.open?.type !== 'keyword' || state.open.id !== id) keywordTab = 'overview';
  state.open = { type: 'keyword', id };
  draw();
}

export function openGroup(name) {
  state.open = { type: 'group', name };
  draw();
}

const text = (value) => document.createTextNode(value);
const BADGE = 'inline-flex shrink-0 items-center gap-1 type-micro whitespace-nowrap h-badge rounded-sm border px-2 border-neutral-border bg-neutral-subtle text-neutral-text';
const number = (value) => value.toLocaleString('en-US');

function ghost(iconName, label, run, size = ICON_SM) {
  const node = button(GHOST, size, [icon(iconName, 'shrink-0 size-icon-sm')], label);
  node.addEventListener('click', run);
  return node;
}

/** What is not in the preview yet says so, as the other mocks do. */
const notYet = (title) => () => toast({ title, description: 'This part is not in the preview.', tone: 'info' });

// -------------------------------------------------------------------------------------------------
// Sections: components/app/inspector/inspector-section.tsx

function card(title, iconName, edit, ...body) {
  const section = el('section', 'rounded-lg border border-border bg-surface');
  const head = el('div', 'flex items-center gap-2 px-4 h-12');
  const words = el('div', 'min-w-0 flex-1 flex items-baseline gap-2');
  words.append(el('h3', 'min-w-0 truncate type-subsection-title', title));
  head.append(icon(iconName, 'size-icon shrink-0 text-foreground-tertiary'), words);
  if (edit) {
    const slot = el('div', 'shrink-0');
    const node = button(SECONDARY, SIZE_SM, [icon('pencil', 'shrink-0 size-icon-sm'), text('Edit')], `Edit ${title}`);
    node.addEventListener('click', edit);
    slot.append(node);
    head.append(slot);
  }
  const inner = el('div', 'px-4 pb-4');
  inner.append(...body);
  section.append(head, inner);
  return section;
}

/** components/app/inspector/key-values.tsx */
function keyValues(rows) {
  const list = el('dl', 'grid grid-cols-5 gap-x-4 gap-y-2');
  rows.forEach(([label, value]) => {
    const row = el('div', 'col-span-5 grid grid-cols-subgrid');
    const term = el('dt', 'col-span-2 min-w-0 type-label wrap-anywhere text-foreground-tertiary', label);
    const data = el('dd', 'col-span-3 min-w-0 type-body wrap-anywhere text-foreground');
    data.append(value);
    row.append(term, data);
    list.append(row);
  });
  return list;
}

const plain = (value) => el('span', '', value);
const figure = (value) => el('span', 'num', value);

// -------------------------------------------------------------------------------------------------
// Charts: the card of a chart in the inspector (rank history, search volume by month)

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function chartCard({ title, meta, info, legend, views, body }) {
  const wrap = el('div', 'rounded-lg border border-border bg-surface px-4 pt-3 pb-4');
  const section = el('section', 'flex h-full flex-col gap-3 relative py-1');
  const top = el('div', 'flex items-start gap-2');
  const line = el('div', 'flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2');
  const heading = el('div', 'flex min-w-0 shrink grow basis-56 flex-col');
  const name = el('div', 'flex items-center gap-2');
  name.append(el('h3', 'type-subsection-title', title));
  const note = el('div', 'flex flex-wrap items-center gap-x-2');
  note.append(el('p', 'type-meta', meta));
  heading.append(name, note);
  line.append(heading);
  if (legend) line.append(legend);
  if (views) line.append(views);
  const about = ghost('info', `About ${title}`, () => {}, 'size-6 px-0');
  about.dataset.tip = info;
  top.append(line, about);
  section.append(top, body);
  wrap.append(section);
  return wrap;
}

/** Two toggles of a chart's views: the chart is shown until one is pressed, which swaps it for a table. */
function viewButtons(options) {
  const group = el('div', 'flex items-center gap-1');
  group.setAttribute('role', 'group');
  options.forEach(([iconName, label, run]) => {
    const node = ghost(iconName, label, () => run(node));
    node.setAttribute('aria-pressed', 'false');
    group.append(node);
  });
  return group;
}

function plainTable(columns, rows) {
  const wrap = el('div', 'relative overflow-x-auto rounded-lg border border-border bg-surface');
  const table = el('table', 'w-full');
  const head = el('tr', '');
  columns.forEach((label) => head.append(el('th', 'h-row-header px-3 type-table-header whitespace-nowrap first:px-4 last:px-4 text-left', label)));
  const thead = el('thead', 'bg-surface-subtle');
  thead.append(head);
  const tbody = el('tbody', '');
  rows.forEach((cells) => {
    const tr = el('tr', 'h-row-compact border-t border-border-subtle');
    cells.forEach((cell, index) => {
      const td = el(index === 0 ? 'th' : 'td', index === 0 ? 'px-4 type-table font-normal text-foreground text-left' : 'px-3 num type-table text-foreground-secondary last:px-4 whitespace-nowrap text-left');
      td.append(cell);
      tr.append(td);
    });
    tbody.append(tr);
  });
  table.append(thead, tbody);
  wrap.append(table);
  return wrap;
}

function dates() {
  // Thirty checks over the last 90 days, ending on the day of the page
  return Array.from({ length: 30 }, (_, at) => {
    const day = new Date(Date.UTC(2026, 10, 4) - (29 - at) * 3 * 86400000);
    return `${MONTHS[day.getUTCMonth()]} ${day.getUTCDate()}`;
  });
}

/** The days of the history on which the own site was not checked: a few at the start, as for a keyword added later. */
function unchecked(keyword) {
  const seed = [...keyword.keyword].reduce((total, letter) => (total * 31 + letter.charCodeAt(0)) % 9973, 7);
  return new Set(Array.from({ length: seed % 4 }, (_, at) => at));
}

/** The rank history chart of the app (lib/charts/rank-chart.ts): ranks 1 to 100 on a linear axis, 1 at the top. */
function rankHistory(keyword) {
  const own = keyword.ranks[state.device];
  const days = dates();
  const rivals = rankedBrands(keyword).filter((brand) => !brand.own);
  const seeds = rivals.map((brand, at) => [brand, series(brand.rank, keyword.keyword.length + at * 5)]);
  const missing = unchecked(keyword);
  const ownValues = isRank(own) ? series(own, keyword.keyword.length).map((value, at) => (missing.has(at) ? null : Math.round(value))) : null;
  const ranked = ownValues === null ? 0 : ownValues.filter((value) => value !== null).length;
  const checks = ownValues === null ? days.length : days.length - missing.size;
  const names = [{ name: 'Eventus Security (you)', color: 1 }, ...rivals.map((brand) => ({ name: brand.name, color: brand.color }))];
  const legend = el('ul', 'flex basis-full flex-wrap items-center gap-3');
  legend.setAttribute('aria-label', 'Series in Rank history');
  const hidden = new Set();
  let redraw = () => {};
  names.forEach(({ name, color }) => {
    const item = el('li', '');
    const toggle = el('button', 'inline-flex items-center gap-1.5 rounded-xs type-label outline-none focus-visible:focus-ring aria-[pressed=false]:text-foreground-tertiary aria-[pressed=false]:line-through');
    toggle.type = 'button';
    toggle.setAttribute('aria-pressed', 'true');
    toggle.append(el('span', `size-2 rounded-full bg-chart-${color}`), text(name));
    toggle.addEventListener('click', () => {
      if (hidden.has(name)) hidden.delete(name);
      else hidden.add(name);
      toggle.setAttribute('aria-pressed', String(!hidden.has(name)));
      redraw();
    });
    item.append(toggle);
    legend.append(item);
  });
  const chartArea = el('div', 'relative min-h-0 flex-1');
  const chart = chartHost(180, 'Rank history');
  chartArea.append(chart);
  const rows = days.map((day, at) => [text(day), ...[ownValues?.[at], ...seeds.map(([, values]) => values[at])].map((value) => (value === undefined || value === null ? text('Not known') : el('span', 'num', String(Math.round(value)))))]);
  const table = plainTable(['Date', 'You', ...rivals.map((brand) => brand.name)], rows);
  table.hidden = true;
  chartArea.append(table);
  const charts = window.PreviewCharts;
  const build = () => {
    const axes = charts.axisTheme();
    const label = { color: charts.token('chart-label'), fontFamily: charts.fontFamily(), fontSize: 12 };
    const line = (name, color, values, own) => ({
      name,
      type: 'line',
      color: charts.token(`chart-${color}`),
      data: values,
      symbol: 'circle',
      symbolSize: 4,
      showSymbol: true,
      connectNulls: false,
      lineStyle: { width: own ? 1.5 : 1, opacity: own ? 1 : 0.7 },
      endLabel: { show: true, formatter: (params) => String(params.value), color: charts.token(`chart-${color}`), fontSize: 12, fontFamily: charts.fontFamily() },
      emphasis: { disabled: true },
    });
    const shown = [
      ...(ownValues && !hidden.has(names[0].name) ? [line(names[0].name, 1, ownValues, true)] : []),
      ...seeds.filter(([brand]) => !hidden.has(brand.name)).map(([brand, values]) => line(brand.name, brand.color, values.map((value) => Math.round(value)), false)),
    ];
    const first = shown[0] ?? line('none', 1, [], true);
    first.markLine = {
      silent: true,
      symbol: 'none',
      data: [3, 10, 20].map((rank) => ({
        yAxis: rank,
        name: `Top ${rank}`,
        lineStyle: { type: 'dashed', width: 1, color: charts.token('chart-axis') },
        // The guides carry no label: the series end labels have the right edge to themselves
        label: { show: false },
      })),
    };
    // The days that were not checked are bands from the top of the plot to the bottom
    if (missing.size > 0) {
      first.markArea = {
        silent: true,
        itemStyle: { color: charts.token('chart-other', 0.22) },
        data: [...missing].map((at) => [{ xAxis: Math.max(0, at - 0.5) }, { xAxis: at + 0.5 }]),
      };
    }
    return {
      animation: false,
      grid: { ...charts.GRID, top: 24, right: 32 },
      xAxis: { type: 'category', data: days, boundaryGap: false, ...axes.x, axisLabel: { ...axes.x.axisLabel, interval: 3 } },
      yAxis: {
        type: 'value',
        inverse: true,
        min: 1,
        max: 100,
        name: 'Rank (1 = best)',
        nameLocation: 'start',
        nameGap: 8,
        nameTextStyle: { ...label, align: 'left' },
        ...axes.y,
        axisLabel: { ...axes.y.axisLabel, customValues: [1, 20, 50, 100] },
      },
      tooltip: charts.tooltipTheme((list) => list.map((item) => ({ color: item.color, name: item.seriesName, value: String(item.value) }))),
      series: shown,
    };
  };
  disposers.push(mountChart(chart, build, { onChart: (instance) => { redraw = () => instance.setOption(build(), true); } }));
  const views = viewButtons([['table-2', 'Table', (node) => {
    const on = node.getAttribute('aria-pressed') !== 'true';
    node.setAttribute('aria-pressed', String(on));
    table.hidden = !on;
    chart.hidden = on;
  }]]);
  views.classList.add('basis-full');
  const meta = `Last 90 days · ${checks} checks, ${ranked} ranked`;
  return chartCard({ title: 'Rank history', meta, info: 'How the rank of this keyword changed over the period. 1 is first.', legend, views, body: chartArea });
}

function volumeByMonth(keyword) {
  const values = monthly(keyword);
  const labels = values.map((_, at) => {
    const day = new Date(Date.UTC(2026, 9 - 11 + at, 1));
    return MONTHS[day.getUTCMonth()];
  });
  const first = values[0];
  const last = values.at(-1);
  const trend = first === 0 ? 0 : ((last / first) ** (1 / 11) - 1) * 100;
  const meta = `${values.length} months · DataForSEO Labs · Trend ${trend >= 0 ? '+' : ''}${trend.toFixed(1)}% a month`;
  const area = el('div', 'relative min-h-0 flex-1');
  const chart = chartHost(180, 'Search volume by month');
  const table = plainTable(['Month', 'Searches'], values.map((value, at) => [text(labels[at]), el('span', 'num', number(value))]));
  table.hidden = true;
  area.append(chart, table);
  const charts = window.PreviewCharts;
  disposers.push(
    mountChart(chart, () => {
      const axes = charts.axisTheme();
      return {
        animation: false,
        grid: { ...charts.GRID },
        xAxis: { type: 'category', data: labels, ...axes.x },
        yAxis: { type: 'value', ...axes.y, axisLabel: { ...axes.y.axisLabel, formatter: (value) => number(value) } },
        tooltip: charts.tooltipTheme((list) => list.map((item) => ({ color: item.color, name: 'Searches', value: number(item.value) }))),
        series: [{ type: 'bar', data: values, color: charts.token('chart-1'), barMaxWidth: 24, itemStyle: { borderRadius: [2, 2, 0, 0] } }],
      };
    }),
  );
  const toggle = (node, other) => {
    const on = node.getAttribute('aria-pressed') !== 'true';
    node.setAttribute('aria-pressed', String(on));
    other.setAttribute('aria-pressed', 'false');
    table.hidden = !on;
    chart.hidden = on;
  };
  const group = el('div', 'flex items-center gap-1');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Search volume by month view');
  const patterns = ghost('grid-3x3', 'Patterns', () => {});
  const asTable = ghost('table-2', 'Table', () => toggle(asTable, patterns));
  patterns.setAttribute('aria-pressed', 'false');
  asTable.setAttribute('aria-pressed', 'false');
  group.append(patterns, asTable);
  return chartCard({ title: 'Search volume by month', meta, info: 'How many times a month people search Google for this keyword.', views: group, body: area });
}

// -------------------------------------------------------------------------------------------------
// The keyword

function metricStrip(keyword) {
  const known = keyword.volume !== 0;
  const level = keyword.kd === null ? null : keyword.kd < 34 ? 'Low' : keyword.kd < 67 ? 'Medium' : 'High';
  const tiles = [
    { label: 'Volume', badge: known ? 'Estimate' : null, value: known ? volumeText(keyword.volume) : 'No data', note: known ? 'Per month, as of Oct 2026' : 'None at this location' },
    { label: 'Difficulty', value: keyword.kd === null ? 'No data' : String(keyword.kd), note: level === null ? 'Competition unknown' : `${level} competition` },
    { label: 'CPC', value: keyword.cpc ? `$${keyword.cpc.toFixed(2)}` : 'No data', note: keyword.cpc ? 'Per click, USD' : 'None at this location' },
  ];
  const group = el('div', '');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Metrics for this keyword');
  const grid = el('dl', 'grid overflow-hidden rounded-lg border bg-surface border-border-subtle');
  grid.style.gridTemplateColumns = 'repeat(3, minmax(0px, 1fr))';
  tiles.forEach((tile, at) => {
    const cell = el('div', `flex min-w-0 flex-col p-3${at > 0 ? ' border-l border-border-subtle' : ''}`);
    const term = el('dt', 'flex min-w-0 items-center gap-1 type-label');
    term.append(el('span', 'block min-w-0 truncate text-foreground-tertiary', tile.label));
    if (tile.badge) term.append(el('span', 'inline-flex shrink-0 items-center gap-1 type-micro whitespace-nowrap text-info-text', tile.badge));
    const data = el('dd', 'flex min-w-0 flex-col');
    const line = el('span', 'flex min-w-0 items-baseline gap-2');
    line.append(el('span', 'shrink-0 num text-foreground type-metric-sm', tile.value));
    data.append(line, el('span', 'block min-w-0 truncate type-meta text-foreground-tertiary', tile.note));
    cell.append(term, data);
    grid.append(cell);
  });
  group.append(grid);
  return group;
}


/** The group picker the chip opens (keyword-inspector/group-chip.tsx): the project's groups, Cancel and Save. */
function groupPicker(chip, keyword) {
  popover(chip, (panel, api) => {
    panel.classList.add('w-96', 'gap-3', 'p-3');
    let chosen = keyword.group ?? UNGROUPED;
    panel.append(el('h2', 'type-subsection-title', 'Groups'));
    const list = el('div', 'flex flex-col gap-1');
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-label', 'Groups');
    [UNGROUPED, ...groupNames()].forEach((name) => {
      const label = el('label', 'min-h-8 px-2 rounded-md flex items-center gap-2 type-body hover:bg-surface-hover cursor-pointer');
      const radio = el('input', 'accent-primary');
      radio.type = 'radio';
      radio.name = 'keyword-group';
      radio.checked = name === chosen;
      radio.addEventListener('change', () => {
        chosen = name;
      });
      label.append(radio, el('span', 'min-w-0 truncate', name === UNGROUPED ? 'No group' : name));
      list.append(label);
    });
    const actions = el('div', 'flex justify-end gap-2');
    const cancel = button(SECONDARY, SIZE_SM, [document.createTextNode('Cancel')]);
    cancel.addEventListener('click', api.close);
    const save = button(PRIMARY, SIZE_SM, [document.createTextNode('Save')]);
    save.addEventListener('click', () => {
      moveKeywords(new Set([keyword.id]), chosen);
      api.close();
      toast({ title: 'Groups saved', description: `${keyword.keyword} is in ${chosen === UNGROUPED ? 'no group' : chosen}.`, tone: 'success' });
      refresh();
    });
    actions.append(cancel, save);
    panel.append(list, actions);
  }, { label: 'Groups' });
}

function keywordPanel(keyword) {
  const panel = el('div', 'min-w-0 rounded-xs outline-none focus-visible:focus-ring flex flex-col gap-3 p-4');
  panel.setAttribute('role', 'tabpanel');
  // The brands of the Brands column, best rank first with their rank: the competitors set up in the project are not listed
  const brands = rankedBrands(keyword);
  const rivals = el('div', '');
  if (brands.length === 0) rivals.append(el('p', 'type-body text-foreground-secondary', 'No brand ranks for this keyword yet'));
  else {
    const list = el('ol', 'flex flex-col -mx-2');
    brands.forEach((brand, index) => {
      const main = el('span', 'flex min-w-0 items-center gap-2');
      main.append(el('span', `size-2 shrink-0 rounded-xs bg-chart-${brand.color}`), el('span', 'truncate type-body text-foreground', brand.name));
      if (brand.own) main.append(el('span', `${NEUTRAL_BADGE} shrink-0`, 'You'));
      list.append(listRow({ place: index + 1, main, value: el('span', 'num type-body text-foreground', String(brand.rank)), own: brand.own }));
    });
    rivals.append(list);
  }
  panel.append(
    metricStrip(keyword),
    rankHistory(keyword),
    volumeByMonth(keyword),
    card('Competitors', 'swords', null, rivals),
  );
  return panel;
}

// -------------------------------------------------------------------------------------------------
// The group

/** "5h ago", from the time of the last check and the time of the page. */
function relative(updated) {
  const parts = /Nov (\d+), (\d+):(\d+)/.exec(updated ?? '');
  if (!parts) return null;
  const now = store.updated === 'Updated just now' ? 14 * 60 + 30 : 8 * 60 + 12;
  const then = (Number(parts[1]) - 4) * 1440 + Number(parts[2]) * 60 + Number(parts[3]);
  const minutes = Math.max(0, now - then);
  return minutes < 60 ? `${minutes}m ago` : minutes < 1440 ? `${Math.floor(minutes / 60)}h ago` : `${Math.floor(minutes / 1440)}d ago`;
}

function groupPanel(name) {
  const items = shown().filter((keyword) => groupOf(keyword) === name);
  const m = measures(items);
  const device = state.device === 'desktop' ? 'Desktop' : 'Mobile';
  const share = (count) => figure(`${count} of ${m.count}`);
  const checked = relative(m.updated);
  const panel = el('div', 'flex flex-col gap-3 p-4');
  panel.append(
    card(`On ${device}`, 'chart-column', null, keyValues([
      ['Keywords', figure(number(m.count))],
      ['Top 3', share(m.top3)],
      ['Top 10', share(m.top10)],
      ['Top 20', share(m.top20)],
      ['Search volume', figure(number(m.volume))],
      ['Cited in Google AI Overview', share(m.cited)],
      ['Last checked', checked === null ? el('span', 'text-foreground-tertiary', 'Not checked') : plain(checked)],
    ])),
    card('Keywords and their rank', 'list-ordered', null,
      plainTable(['Keyword', 'Rank'], items.sort((a, b) => b.volume - a.volume).map((keyword) => {
        const open = button(LINK, 'h-auto px-0', [text(keyword.keyword)], `Open ${keyword.keyword}`);
        open.addEventListener('click', () => openKeyword(keyword.id));
        return [open, rankCell(keyword, state.device)];
      })),
    ),
  );
  return panel;
}

// -------------------------------------------------------------------------------------------------
// The frame: components/app/inspector/inspector.tsx

function moreMenu(trigger, label, entries) {
  popover(trigger, (panel, api) => {
    panel.className = 'fixed z-(--z-dialog) max-h-(--size-popover-max-h) max-w-menu-max min-w-menu-min overflow-y-auto p-1 rounded-lg border border-border bg-surface-elevated shadow-popover outline-none';
    entries.forEach(([name, run]) => {
      const row = el('button', 'flex h-8 w-full cursor-default items-center gap-2 rounded-md px-2 type-body text-foreground outline-none select-none hover:bg-surface-elevated-hover focus-visible:bg-surface-elevated-hover');
      row.type = 'button';
      row.setAttribute('role', 'menuitem');
      row.append(el('span', 'min-w-0 flex-1 truncate text-left', name));
      row.addEventListener('click', () => {
        api.close();
        run();
      });
      panel.append(row);
    });
  }, { label });
}

function step(delta) {
  const ids = shown().map((keyword) => keyword.id);
  const index = ids.indexOf(state.open.id);
  const next = ids[index + delta];
  if (next) openKeyword(next);
}

const check = (ids) => () => {
  recheck(ids);
  toast({ title: 'Check finished', description: `${plural(ids.size, 'keyword')} checked. The ranks are up to date.`, tone: 'success' });
  refresh();
};

function draw() {
  host?.remove();
  disposers.forEach((dispose) => dispose());
  disposers = [];
  const open = state.open;
  if (!open) return;
  const keyword = open.type === 'keyword' ? store.keywords.find((candidate) => candidate.id === open.id) : null;
  if (open.type === 'keyword' && !keyword) return closeDrawer();
  const label = open.type === 'keyword' ? keyword.keyword : open.name;
  host = el('aside', 'flex flex-col rounded-xl border border-border bg-background shadow-inspector fixed top-inspector-top right-3 bottom-3 z-(--z-drawer)');
  host.setAttribute('aria-label', open.type === 'keyword' ? `Keyword ${label}` : `Group ${label}`);
  // Resizable like every drawer: a handle on the left edge, one saved width, 640 px until the person picks one
  globalThis.PreviewUI.attachResizableWidth(host).apply(640);
  const frame = el('div', 'flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl');
  const head = el('div', 'flex flex-col gap-2 px-4 pt-4');
  const titleRow = el('div', 'flex items-start gap-2');
  // The title and, for a keyword, its group chip after the last word: the chip never pushes the buttons
  const titleBox = el('div', 'min-w-0 flex-1');
  titleBox.append(el('h2', 'inline type-inspector-title text-foreground outline-none', label));
  titleRow.append(titleBox);
  const tools = el('div', 'flex shrink-0 items-center gap-1');
  if (open.type === 'keyword') tools.append(ghost('maximize-2', 'Open page', notYet('The keyword page')));
  const more = ghost('ellipsis-vertical', `More actions for ${label}`, () => {});
  if (open.type === 'keyword') {
    moreMenu(more, 'More actions', [
      ['Copy keyword', () => {
        navigator.clipboard?.writeText(keyword.keyword);
        toast({ title: 'Keyword copied', tone: 'success' });
      }],
      ['Edit tracking settings', () => openTracking(keyword)],
      [keyword.archived ? 'Unarchive keyword' : 'Archive keyword', () => {
        archiveKeywords(new Set([keyword.id]), !keyword.archived);
        closeDrawer();
        refresh();
      }],
      ['Delete keyword', () => confirmDialog({ title: `Delete ${keyword.keyword}?`, description: 'Its history is deleted with it.', confirmLabel: 'Delete', danger: true, onConfirm: () => {
        deleteKeywords(new Set([keyword.id]));
        closeDrawer();
        refresh();
      } })],
    ]);
  } else {
    const real = open.name !== UNGROUPED && store.groups.some((group) => group.name === open.name);
    moreMenu(more, 'More actions', [
      ['Add keywords', () => openAdd({ group: open.name, countries: addScope() })],
      ...(real ? [['Rename group', () => openRename(open.name)], ['Delete group', () => confirmDeleteGroup(open.name, closeDrawer)]] : []),
    ]);
  }
  tools.append(more, ghost('x', 'Close', closeDrawer));
  titleRow.append(tools);
  const badgeRow = el('div', 'flex items-center gap-2');
  const badges = el('div', 'flex min-w-0 flex-1 flex-wrap gap-1.5');
  if (open.type === 'keyword') {
    badges.append(el('span', BADGE, `${keyword.country} · ${state.device === 'desktop' ? 'Desktop' : 'Mobile'}`), el('span', BADGE, 'Google · English'), el('span', BADGE, 'Depth: Standard'));
    if (keyword.archived) badges.append(el('span', 'inline-flex shrink-0 items-center gap-1 type-micro whitespace-nowrap h-badge rounded-sm border px-2 border-warning-border bg-warning-subtle text-warning-text', 'Archived'));
    // The keyword's group: the first, and "+N" for the others; a click opens the group picker. None, no chip.
    const groupNames = keyword.group ? [keyword.group] : [];
    if (groupNames.length > 0) {
      const chip = el('button', `${BADGE} max-w-48 cursor-pointer hover:bg-neutral-border focus-visible:focus-ring`);
      chip.type = 'button';
      chip.dataset.tip = groupNames.join(', ');
      chip.setAttribute('aria-label', `Groups: ${groupNames.join(', ')}. Change groups`);
      chip.append(el('span', 'truncate', groupNames[0]));
      if (groupNames.length > 1) chip.append(el('span', 'text-foreground-tertiary', `+${groupNames.length - 1}`));
      groupPicker(chip, keyword);
      chip.classList.add('ml-2', 'align-middle', 'inline-flex');
      titleBox.append(chip);
    }
  }
  const frequent = el('div', 'shrink-0');
  const ids = open.type === 'keyword' ? new Set([keyword.id]) : new Set(shown().filter((candidate) => groupOf(candidate) === open.name).map((candidate) => candidate.id));
  const checkNow = button(SECONDARY, SIZE_SM, [icon('refresh-cw', 'shrink-0 size-icon-sm'), text('Check now')]);
  checkNow.addEventListener('click', check(ids));
  frequent.append(checkNow);
  badgeRow.append(badges, frequent);
  const metaRow = el('div', 'flex min-h-control-sm items-center gap-2');
  const meta = el('p', 'flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 type-meta');
  const separator = () => el('span', '', '·');
  if (open.type === 'keyword') {
    const order = shown().map((candidate) => candidate.id);
    meta.append(el('span', 'num', 'Keyword'), separator(), el('span', 'num', `${order.indexOf(keyword.id) + 1} of ${order.length}`), separator(), Object.assign(el('span', '', `Metrics updated ${derived(keyword).updated.replace(/,\s*\d{1,2}:\d{2}.*$/, '')}`), { title: `${derived(keyword).updated.replace(/^(\w+ \d+), (.*)$/, '$1, 2026, $2')} UTC` }));
    const nav = el('div', 'flex shrink-0 items-center gap-1');
    nav.append(ghost('chevron-up', 'Previous keyword', () => step(-1)), ghost('chevron-down', 'Next keyword', () => step(1)));
    metaRow.append(meta, nav);
  } else {
    meta.append(el('span', 'num', 'Keyword group'), separator(), el('span', 'num', plural(ids.size, 'keyword')));
    metaRow.append(meta);
  }
  head.append(titleRow, badgeRow, metaRow);
  const bodyWrap = open.type === 'keyword' ? el('div', 'flex min-w-0 flex-col min-h-0 flex-1') : null;
  const scroll = el('div', open.type === 'keyword' ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain' : 'min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-border');
  if (open.type === 'keyword') {
    const tabs = el('div', 'relative flex gap-6 scrollbar-none max-w-full overflow-x-auto border-b border-border mt-1 shrink-0 px-4');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Keyword sections');
    const TAB = 'relative inline-flex h-tab shrink-0 cursor-pointer items-center gap-1.5 outline-none select-none focus-visible:focus-ring-inset after:absolute after:inset-x-0 after:bottom-0 after:h-0.5';
    const subject = keywordNotesSubject(keyword.keyword);
    const panels = { overview: keywordPanel(keyword), notes: el('div', 'flex min-w-0 flex-col gap-3 p-4') };
    panels.notes.setAttribute('role', 'tabpanel');
    const buttons = {};
    const select = (name) => {
      keywordTab = name;
      Object.entries(buttons).forEach(([key, node]) => {
        const on = key === name;
        node.setAttribute('aria-selected', String(on));
        node.tabIndex = on ? 0 : -1;
        node.className = `${TAB} ${on ? 'type-body-strong text-primary-text after:bg-primary' : 'type-body text-foreground-secondary hover:text-foreground'}`;
      });
      scroll.replaceChildren(panels[name]);
    };
    const fillNotes = (focusKey) => {
      panels.notes.replaceChildren(...notesTab(subject, {
        redraw: (key) => {
          fillNotes(key);
        },
        openPage: openSitePage,
        goToCheck: () => {},
      }));
      if (focusKey) panels.notes.querySelector(`[data-restore="${focusKey}"]`)?.focus();
      const count = noteCount(subject);
      buttons.notes.replaceChildren('Notes', ...(count > 0 ? noteBadge(count, plural) : []));
    };
    [['overview', 'Overview'], ['notes', 'Notes']].forEach(([key, label]) => {
      const node = el('button', TAB, label);
      node.type = 'button';
      node.setAttribute('role', 'tab');
      node.addEventListener('click', () => select(key));
      buttons[key] = node;
      tabs.append(node);
    });
    fillNotes();
    select(keywordTab);
    bodyWrap.append(tabs, scroll);
  } else scroll.append(groupPanel(open.name));
  frame.append(head, bodyWrap ?? scroll);
  host.append(frame);
  host.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeDrawer();
  });
  document.body.append(host);
  host.querySelector('h2')?.setAttribute('tabindex', '-1');
}

export const redrawDrawer = () => {
  if (state.open) draw();
};
window.addEventListener('preview-leave', closeDrawer);
