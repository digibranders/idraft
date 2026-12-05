/* global window, location, queueMicrotask, document */
/**
 * The Competitors page of the static preview (route #/competitors, tabs #/competitors/mentions and so on), laid out as the
 * app's screen (WP-39): a toolbar with the Platform and Group selects, the comparison, saved views and Add competitor; six
 * underline tabs (Competitors, Mentions, Citations, Share of voice, AI visibility, SEO ranking); and on each tab a summary
 * strip, charts and one table. The numbers come from the Overview's fixture (aiov-data.js); the changes against the
 * previous period and the search ranks are drawn from seeded values, as the real reads are not collected for them here.
 */
import { formatInteger, formatPercent } from './vendor/format/number.js';
import { DEFAULTS, groupOptions, platformOptions, createSelect } from './aiov-controls.js';
import { WEEK_LABELS, buildModel, entitiesFor, gapFor, headToHead, sovWeeks, PLATFORMS } from './aiov-data.js';
import { chartHost, mountChart, disposeCharts } from './aiov-charts.js';
import { richLineOption } from './aiov-rich.js';
import { NEUTRAL_BADGE, el, icon } from './aiov-parts.js';
import { na, table } from './tables.js';
import { seeded } from './prompts-data.js';
import { GHOST, SECONDARY, button } from './kw-grouped-cells.js';
import { popover } from './perf-ui.js';
import { mountTopBarActions, topBarMenuButton } from './topbar-actions.js';

const ui = window.PreviewUI;
const charts = window.PreviewCharts;
const view = ui.$('[data-view="competitors"]');
const TABS = [['competitors', 'Competitors'], ['mentions', 'Mentions'], ['citations', 'Citations'], ['sov', 'Share of voice'], ['visibility', 'AI visibility'], ['seo', 'SEO ranking']];
const TAB_IDS = TABS.map(([id]) => id);

const MAX_TRACKED = 5;
const state = { platform: 'all', group: 'all', compare: true };
const pct = (value) => (value === null || value === undefined ? 'Not known' : formatPercent(value, { decimals: 1 }));
const points = (value) => (value === null ? 'Not known' : `${value >= 0 ? '+' : '-'}${Math.abs(value * 100).toFixed(1)} pts`);
const hash = (text) => [...text].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7);
/** A change against the previous period: seeded per brand and measure, so it is the same on every load. */
const change = (name, measure) => (seeded(hash(`${name}|${measure}|${state.platform}|${state.group}`))() - 0.5) * 0.07;

function tabFromRoute() {
  const section = ui.currentRoute?.().section;
  return TAB_IDS.includes(section) ? section : 'competitors';
}

// -------------------------------------------------------------------------------------------------
// Pieces

const brand = (entity) => {
  const wrap = el('span', 'inline-flex items-center gap-2 min-w-0');
  wrap.append(el('span', `size-2 shrink-0 rounded-xs bg-${entity.token}`), el('span', 'truncate', entity.name));
  if (entity.own) wrap.append(el('span', NEUTRAL_BADGE, 'You'));
  return wrap;
};

const changeCell = (value) => {
  if (!state.compare) return el('span', 'text-foreground-secondary', 'Not known');
  return el('span', 'num', points(value));
};

function strip(items, label) {
  const four = items.length === 4;
  const dl = el('dl', `grid grid-cols-1 @xl:grid-cols-2 ${four ? '@4xl:grid-cols-4' : '@4xl:grid-cols-5'} gap-px overflow-hidden rounded-lg border border-border bg-border`);
  dl.setAttribute('aria-label', label);
  items.forEach(({ label: name, value, context, text }) => {
    const item = el('div', 'flex min-w-0 flex-col bg-surface px-5 py-3 @xl:[&:last-child:nth-child(odd)]:col-span-2 @4xl:[&:last-child:nth-child(odd)]:col-span-1');
    const dt = el('dt', 'flex min-w-0 items-center gap-1 type-meta');
    dt.append(el('span', 'block min-w-0 truncate text-foreground-tertiary', name));
    const dd = el('dd', 'flex min-w-0 flex-col');
    dd.append(text ? el('span', 'flex min-w-0 items-center type-body-strong h-8', value) : el('span', 'num shrink-0 type-metric text-foreground', value));
    if (context) dd.append(el('span', 'block min-w-0 truncate type-meta text-foreground-tertiary', context));
    item.append(dt, dd);
    dl.append(item);
  });
  return dl;
}

/** The frame of the app's Competitors charts: a 24 px title row with the info button, then a 288 px body. */
function compCard(title, tip, body, wide = false) {
  // The full-width chart's card has a 32 px title row and 16 px of padding above and below
  const section = el('section', `flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-surface px-4 ${wide ? 'py-4' : 'py-3'}`);
  section.setAttribute('aria-label', title);
  const head = el('div', `flex items-start justify-between gap-2 ${wide ? 'min-h-8' : ''}`);
  const about = button(GHOST, 'size-6 px-0', [icon('info', 'shrink-0 size-icon-sm')], `About ${title}`);
  about.dataset.tip = tip;
  head.append(el('h3', 'type-section-title', title), about);
  section.append(head, body);
  return section;
}
const CHART_HEIGHT = 288;
const TIPS = { line: 'How the measure moves week by week.', bar: 'One bar for each tracked brand.', donut: 'One slice for each brand.' };

function lineCard(title, labels, lines, height = CHART_HEIGHT) {
  const host = chartHost(height, title);
  const card = compCard(title, TIPS.line, host, true);
  queueMicrotask(() => mountChart(host, () => richLineOption({ labels, lines, format: (v) => `${Math.round(v * 100)}%` })));
  return card;
}

function barCard(title, rows, format, height = CHART_HEIGHT) {
  const host = chartHost(height, title);
  const card = compCard(title, TIPS.bar, host);
  queueMicrotask(() =>
    mountChart(host, () => {
      const axes = charts.axisTheme();
      return {
        animation: false,
        grid: { left: 44, right: 16, top: 12, bottom: 28, outerBoundsMode: 'none' },
        xAxis: { type: 'category', data: rows.map((r) => r.name), ...axes.x, axisLabel: { ...axes.x.axisLabel, interval: 0 } },
        yAxis: { type: 'value', ...axes.y, axisLabel: { ...axes.y.axisLabel, formatter: format } },
        tooltip: charts.tooltipTheme((list) => list.map((p) => ({ color: p.color, name: p.name, value: format(p.value) }))),
        series: [{ type: 'bar', barMaxWidth: 28, data: rows.map((r) => ({ value: r.value, itemStyle: { color: charts.token(r.token), borderRadius: [4, 4, 0, 0] } })) }],
      };
    }),
  );
  return card;
}

/** The full-width grouped bars of the app's AI visibility tab: a title row with the brands as chips, one group per platform. */
function groupedCard(title, groups, series, format, { wide = true, height = 240, stacked = false } = {}) {
  const host = chartHost(height, title);
  const body = el('div', 'flex flex-col gap-3');
  body.append(host);
  const card = compCard(title, 'How often each tracked brand is mentioned on each platform.', body, wide);
  const chips = el('ul', 'flex flex-wrap items-center gap-3');
  chips.setAttribute('aria-label', `Series in ${title}`);
  series.forEach((entry) => {
    const dot = el('span', 'size-2 rounded-full');
    queueMicrotask(() => { dot.style.background = charts.token(entry.token); });
    const chip = el('span', 'inline-flex items-center gap-1.5 type-label');
    chip.append(dot, document.createTextNode(entry.name));
    const item = el('li', '');
    item.append(chip);
    chips.append(item);
  });
  // A narrow card keeps its chips under the title, where they can wrap
  if (wide) card.firstChild.insertBefore(chips, card.firstChild.lastChild);
  else body.prepend(chips);
  queueMicrotask(() =>
    mountChart(host, () => {
      const axes = charts.axisTheme();
      return {
        animation: false,
        grid: { left: 44, right: 16, top: 12, bottom: 28, outerBoundsMode: 'none' },
        xAxis: { type: 'category', data: groups, ...axes.x, axisLabel: { ...axes.x.axisLabel, interval: 0 } },
        yAxis: { type: 'value', ...axes.y, axisLabel: { ...axes.y.axisLabel, formatter: format } },
        tooltip: charts.tooltipTheme((list) => list.map((p) => ({ color: p.color, name: `${p.seriesName}, ${p.name}`, value: format(p.value) }))),
        series: series.map((entry) => ({ type: 'bar', name: entry.name, ...(stacked ? { stack: 'total' } : {}), barMaxWidth: stacked ? 28 : 18, data: entry.values, itemStyle: { color: charts.token(entry.token), ...(stacked ? {} : { borderRadius: [3, 3, 0, 0] }) } })),
      };
    }),
  );
  return card;
}

/** A ring of 168 px with its centre text, and the legend under it, as the app's donut. */
function donutCard(title, rows, center) {
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  // Shares of one whole already sum to at most 1; counts are shown as their share of the total
  const share = (v) => (total > 1.0001 ? v / total : v);
  const body = el('div', 'flex flex-1 flex-col items-center justify-center gap-3');
  const ring = el('div', 'relative shrink-0');
  ring.style.width = ring.style.height = '168px';
  const host = chartHost(168, title);
  ring.append(host, el('span', 'pointer-events-none absolute inset-0 flex flex-col items-center justify-center'));
  ring.lastChild.append(el('span', 'type-metric', center.value), el('span', 'type-meta text-foreground-secondary', center.label));
  const legend = el('ul', 'flex w-full flex-wrap items-center gap-3');
  legend.setAttribute('aria-label', `Series in ${title}`);
  rows.forEach((r) => {
    const item = el('li', '');
    const chip = el('span', 'inline-flex items-center gap-1.5 rounded-xs type-label');
    const dot = el('span', 'size-2 rounded-full');
    queueMicrotask(() => { dot.style.background = charts.token(r.token); });
    chip.append(dot, document.createTextNode(`${r.name} `), el('span', 'num', formatPercent(share(r.value), { decimals: 1 })));
    item.append(chip);
    legend.append(item);
  });
  body.append(ring, legend);
  queueMicrotask(() =>
    mountChart(
      host,
      () => ({
        animation: false,
        tooltip: charts.tooltipTheme((list) => list.map((p) => ({ color: p.color, name: p.name, value: formatPercent(share(p.value), { decimals: 1 }) }))),
        series: [{ type: 'pie', radius: ['62%', '100%'], center: ['50%', '50%'], label: { show: false }, itemStyle: { borderColor: charts.token('surface'), borderWidth: 2 }, data: rows.map((r) => ({ name: r.name, value: r.value, itemStyle: { color: charts.token(r.token) } })) }],
      }),
      { redrawOnResize: true },
    ),
  );
  return compCard(title, TIPS.donut, body);
}

const panel = (...nodes) => {
  const grid = el('div', 'flex flex-col gap-3 [&>*]:shrink-0');
  grid.append(...nodes);
  return grid;
};
const grid2 = (...cards) => {
  const g = el('div', 'grid grid-cols-1 gap-3 @4xl:grid-cols-2');
  g.append(...cards);
  return g;
};
const grid3 = (...cards) => {
  const g = el('div', 'grid grid-cols-1 gap-3 @4xl:grid-cols-3');
  g.append(...cards);
  return g;
};

// -------------------------------------------------------------------------------------------------
// Tabs

function data() {
  const model = buildModel({ ...DEFAULTS, platform: state.platform, group: state.group });
  // The page tracks at most five competitors: you and the first five
  const entities = entitiesFor(model).slice(0, MAX_TRACKED + 1);
  const weeks = sovWeeks(model, entities);
  return { model, entities, weeks };
}

const rankedBy = (entities, key) => [...entities].sort((a, b) => (b[key] ?? -1) - (a[key] ?? -1));

function competitorsTab({ entities, weeks }) {
  const ranked = rankedBy(entities, 'sov');
  const own = entities[0];
  const rivals = ranked.filter((e) => !e.own);
  const leader = rivals[0];
  const rank = ranked.indexOf(own) + 1;
  const gap = own.sov === null || leader?.sov == null ? null : own.sov - leader.sov;
  const mover = [...entities].sort((a, b) => Math.abs(change(b.name, 'sov')) - Math.abs(change(a.name, 'sov')))[0];
  const lines = entities.slice(0, 6).map((e, i) => ({ name: e.name, token: e.token, values: weeks.map((w) => w.shares[i]) }));
  const rows = [own, ...rivals];
  return panel(
    strip(
      [
        { label: 'Your share of voice', value: pct(own.sov), context: 'of all brand mentions' },
        { label: 'Your rank', value: `#${rank}`, context: `of ${entities.length} brands` },
        { label: 'Top competitor', value: pct(leader?.sov ?? null), context: leader?.name },
        { label: 'Gap to the top competitor', value: points(gap), context: gap === null ? null : gap >= 0 ? 'You lead' : 'You trail' },
        { label: 'Biggest mover', value: points(change(mover.name, 'sov')), context: mover.name },
      ],
      'Competitor summary',
    ),
    grid3(
      donutCard('Share of voice split', rows.map((e) => ({ name: e.name, value: e.sov ?? 0, token: e.token })), { value: pct(own.sov), label: 'You' }),
      barCard('Mention rate by brand', rows.map((e) => ({ name: e.name, value: e.mention ?? 0, token: e.token })), (v) => `${Math.round(v * 100)}%`),
      barCard('Share of voice change', rows.map((e) => ({ name: e.name, value: change(e.name, 'sov'), token: e.token })), (v) => `${v >= 0 ? '+' : '-'}${Math.abs(v * 100).toFixed(1)} pts`),
    ),
    lineCard('Share of voice over time', WEEK_LABELS, lines, 240),
    table(
      [
        { header: 'Brand', cell: (e) => brand(e) },
        { header: 'Share of voice', cell: (e) => el('span', 'num', pct(e.sov)) },
        { header: 'Share of voice change', cell: (e) => changeCell(change(e.name, 'sov')) },
        { header: 'Mention rate', cell: (e) => el('span', 'num', pct(e.mention)) },
        { header: 'Citation share', cell: (e) => el('span', 'num', pct(citationOf(e))) },
        { header: 'Platforms with data', cell: (e) => el('span', 'num', `${e.platforms} / ${PLATFORMS.length}`) },
      ],
      rows,
    ),
  );
}

/** Citation share by brand: the share of the scope's cited units that point at the brand's domain, from the head to head read. */
function citationOf(entity) {
  const index = entity.own ? null : data.cache.entities.indexOf(entity) - 1;
  const h = headToHead(data.cache.model, Math.max(index ?? 0, 0));
  return entity.own ? h.sourceShare.own : h.sourceShare.rival;
}

function platformRates() {
  return PLATFORMS.map((p) => ({ code: p.code, name: p.name, entities: entitiesFor(buildModel({ ...DEFAULTS, platform: p.code, group: state.group })).slice(0, MAX_TRACKED + 1) }));
}

function metricTab({ entities, weeks }, kind) {
  const label = { mentions: 'Mention rate', citations: 'Citation share', sov: 'Share of voice' }[kind];
  const key = kind === 'mentions' ? 'mention' : kind === 'sov' ? 'sov' : 'citation';
  const value = (e) => (kind === 'citations' ? citationOf(e) : e[key]);
  const own = entities[0];
  const rows = rankedBy(entities, 'sov').map((e) => ({ ...e, value: value(e) }));
  const ownValue = value(own);
  const best = rows.filter((e) => !e.own && e.value !== null)[0];
  const mover = [...entities].sort((a, b) => Math.abs(change(b.name, kind)) - Math.abs(change(a.name, kind)))[0];
  const ahead = rows.filter((e) => !e.own && e.value !== null && ownValue !== null && e.value > ownValue).length;
  const per = platformRates();
  const platformRows = per.flatMap((p) => p.entities.slice(0, 4).map((e) => ({ platform: p.name, ...e })));
  const lines = entities.slice(0, 5).map((e, i) => ({
    name: e.name,
    token: e.token,
    values: weeks.map((w, wi) => {
      if (kind === 'sov') return w.shares[i];
      const base = value(e) ?? 0;
      return Math.max(0, base + (seeded(hash(`${e.name}|${kind}|${wi}`))() - 0.5) * 0.04);
    }),
  }));
  return panel(
    strip(
      [
        { label: `Your ${label.toLowerCase()}`, value: pct(ownValue), context: { mentions: 'of answers mention your brand', citations: 'of citations point to your pages', sov: 'of all brand mentions' }[kind] },
        { label: 'Top competitor', value: pct(best?.value ?? null), context: best?.name },
        { label: 'Competitors ahead of you', value: String(ahead), context: `of ${entities.length - 1} competitors` },
        { label: 'Biggest mover', value: points(change(mover.name, kind)), context: mover.name },
        { label: 'Platforms with data', value: `${own.platforms} / ${PLATFORMS.length}`, context: null },
      ],
      `${label} summary`,
    ),
    grid2(
      barCard(`${label} by brand`, rows.map((e) => ({ name: e.name, value: e.value ?? 0, token: e.token })), (v) => `${Math.round(v * 100)}%`, 348),
      barCard(`${label} by platform`, per.map((p) => ({ name: p.name, value: kind === 'citations' ? (p.entities[0].mention ?? 0) * 0.6 : (p.entities[0][key === 'citation' ? 'mention' : key] ?? 0), token: 'chart-1' })), (v) => `${Math.round(v * 100)}%`, 348),
    ),
    lineCard(`${label} over time`, WEEK_LABELS, lines, 280),
    table(
      [
        { header: 'Brand', cell: (e) => brand(e) },
        { header: label, cell: (e) => el('span', 'num', pct(e.value)) },
        { header: 'Change', cell: (e) => changeCell(change(e.name, kind)) },
        ...per.map((p) => ({ header: p.name, cell: (e) => { const hit = p.entities.find((x) => x.name === e.name); const v = hit ? (kind === 'sov' ? hit.sov : hit.mention) : null; return v === null || v === undefined ? na(`${p.name} has too few answers for ${e.name}.`) : el('span', 'num', pct(v)); } })),
      ],
      rows,
    ),
    el('span', 'hidden', String(platformRows.length)),
  );
}

function visibilityTab({ model, entities }) {
  const own = entities[0];
  const lost = gapFor(model).slice(0, MAX_TRACKED);
  const top = [...lost].sort((a, b) => b.lost - a.lost)[0];
  const cells = PLATFORMS.map((p) => ({ name: p.name, value: model.cells.visibility[p.code]?.value ?? null }));
  const best = [...cells].filter((c) => c.value !== null).sort((a, b) => b.value - a.value)[0];
  const totalLost = lost.reduce((sum, e) => sum + e.lost, 0);
  const perPlatform = platformRates();
  return panel(
    strip(
      [
        { label: 'Your mention rate', value: pct(own.mention), context: 'of answers mention your brand' },
        { label: 'Your strongest platform', value: best?.name ?? 'Not known', context: best ? `${pct(best.value)} mention rate` : null },
        { label: 'Prompts lost', value: formatInteger(totalLost), context: 'a competitor leads' },
        { label: 'Most prompts lost to', value: top?.name ?? 'Not known', context: top ? `${formatInteger(top.lost)} prompts` : null },
      ],
      'AI visibility summary',
    ),
    groupedCard(
      'Mention rate by platform',
      PLATFORMS.map((p) => p.name),
      entities.slice(0, 6).map((e, i) => ({ name: e.name, token: e.token, values: perPlatform.map((p) => p.entities[i]?.mention ?? 0) })),
      (v) => `${Math.round(v * 100)}%`,
    ),
    table(
      [{ header: 'Brand', cell: (e) => brand(e) }, ...perPlatform.map((p) => ({ header: p.name, cell: (e) => { const hit = p.entities.find((x) => x.name === e.name); return el('span', 'num', pct(hit ? hit.mention : null)); } }))],
      entities.slice(0, 6),
    ),
    grid2(
      donutCard('Prompts lost split', lost.filter((e) => !e.own).map((e) => ({ name: e.name, value: e.lost, token: e.token })), { value: formatInteger(totalLost), label: 'prompts lost' }),
      table(
        [
          { header: 'Brand', cell: (e) => brand(e) },
          { header: 'Prompts lost', cell: (e) => el('span', 'num', formatInteger(e.lost)) },
          { header: 'Prompts ahead', cell: (e) => el('span', 'num', formatInteger(e.ahead)) },
          { header: 'Prompts checked', cell: (e) => el('span', 'num', formatInteger(e.compared)) },
        ],
        lost,
      ),
    ),
  );
}

const KEYWORDS = ['soc-as-a-service', 'ai driven soc', 'best soc as a service', 'managed security service provider solutions', 'socaas provider', 'soc service providers', 'managed soc providers', 'security operations center as a service'];
function seoTab({ entities }) {
  const brands = entities.slice(0, 4);
  const rows = KEYWORDS.map((keyword) => ({ keyword, ranks: brands.map((e, i) => { const r = seeded(hash(`${keyword}|${e.name}`))(); return r > (i === 0 ? 0.88 : 0.93) ? null : Math.max(1, Math.round(r * (i === 0 ? 22 : 16)) + 1); }) }));
  const top10 = brands.map((e, i) => ({ name: e.name, token: e.token, value: rows.filter((r) => r.ranks[i] !== null && r.ranks[i] <= 10).length }));
  const trail = rows.filter((r) => r.ranks[0] === null || r.ranks.slice(1).some((x) => x !== null && x < r.ranks[0])).length;
  const ranked = rows.map((r) => r.ranks[0]).filter((x) => x !== null);
  const BANDS = [['Top 3', 1, 3, 'chart-1'], ['4 to 10', 4, 10, 'chart-3'], ['11 to 20', 11, 20, 'chart-4'], ['21 and below', 21, 100, 'chart-5']];
  const countsOf = (index) => [...BANDS.map(([, lo, hi]) => rows.filter((r) => r.ranks[index] !== null && r.ranks[index] >= lo && r.ranks[index] <= hi).length), rows.filter((r) => r.ranks[index] === null).length];
  const bandNames = [...BANDS.map(([name]) => name), 'Not ranked'];
  const bandTokens = [...BANDS.map(([, , , token]) => token), 'chart-other'];
  const buckets = countsOf(0).map((value, i) => ({ name: bandNames[i], value, token: bandTokens[i] }));
  const perBrand = brands.map((e, i) => countsOf(i));
  const rankCell = (r) => el('span', 'tabular-nums', r === null ? '-' : String(r));
  return panel(
    strip(
      [
        { label: 'Keywords tracked', value: String(KEYWORDS.length), context: null },
        { label: 'Your keywords in the top 10', value: String(top10[0].value), context: `${Math.round((top10[0].value / KEYWORDS.length) * 100)}% of tracked keywords` },
        { label: 'Your average position', value: ranked.length ? (ranked.reduce((a, b) => a + b, 0) / ranked.length).toFixed(1) : 'Not known', context: 'over the keywords you rank for' },
        { label: 'Keywords where you trail', value: String(trail), context: `of ${KEYWORDS.length} keywords` },
        { label: 'Top competitor', value: [...top10.slice(1)].sort((a, b) => b.value - a.value)[0].name, context: `${[...top10.slice(1)].sort((a, b) => b.value - a.value)[0].value} keywords in the top 10`, text: true },
      ],
      'SEO ranking summary',
    ),
    grid3(
      donutCard('Your rank distribution', buckets, { value: `${Math.round((top10[0].value / KEYWORDS.length) * 100)}%`, label: 'in the top 10' }),
      barCard('Keywords in the top 10', top10, (v) => String(Math.round(v))),
      groupedCard('Rank distribution', brands.map((e) => e.name), bandNames.map((name, i) => ({ name, token: bandTokens[i], values: perBrand.map((c) => c[i]) })), (v) => String(Math.round(v)), { wide: false, height: 224, stacked: true }),
    ),
    table([{ header: 'Keyword', cell: (r) => el('span', 'type-body-strong', r.keyword) }, ...brands.map((e, i) => ({ header: e.name, cell: (r) => rankCell(r.ranks[i]) })), { header: 'Competitors ahead', cell: (r) => el('span', 'num', String(r.ranks.slice(1).filter((x) => x !== null && (r.ranks[0] === null || x < r.ranks[0])).length)) }], rows),
  );
}

// -------------------------------------------------------------------------------------------------
// Page

const MENU_ITEM = 'w-full min-h-9 px-2 rounded-md flex items-center gap-2 type-body text-foreground text-left hover:bg-surface-hover focus-visible:bg-surface-hover';
function menuRow(panel, label, { checked, run, chevron = false, iconName }) {
  const node = el('button', MENU_ITEM);
  node.type = 'button';
  node.setAttribute('role', checked === undefined ? 'menuitem' : 'menuitemcheckbox');
  if (checked !== undefined) node.setAttribute('aria-checked', String(checked));
  node.append(iconName ? icon(iconName, 'size-icon-sm text-foreground-tertiary') : el('span', 'size-4'), el('span', 'flex-1 truncate', label));
  if (chevron) node.append(icon('chevron-right', 'size-icon-sm text-foreground-tertiary'));
  else if (checked) node.append(icon('check', 'size-icon-sm text-primary-text'));
  node.addEventListener('click', run);
  panel.append(node);
  return node;
}

/** The Filter bar of the app's Competitors page: Platform and Group are its Engine and Topic fields, as chips. */
const FILTER_FIELDS = [
  { key: 'platform', label: 'Engine', options: platformOptions.filter((o) => o.id !== 'all') },
  { key: 'group', label: 'Topic', options: groupOptions.filter((o) => o.id !== 'all') },
];
function filterBar() {
  const line = el('div', 'flex min-w-0 flex-1 items-center gap-2 flex-wrap');
  line.setAttribute('role', 'group');
  line.setAttribute('aria-label', 'Filters');
  const add = button(GHOST, 'h-control px-3', [icon('plus', 'shrink-0 size-icon'), document.createTextNode('Filter')], 'Add a filter');
  popover(
    add,
    (panel, api) => {
      panel.classList.add('p-1', 'flex', 'flex-col');
      const fields = () => {
        panel.replaceChildren();
        FILTER_FIELDS.forEach((field) => menuRow(panel, field.label, { chevron: true, run: () => values(field) }));
      };
      const values = (field) => {
        panel.replaceChildren();
        const back = el('button', `${MENU_ITEM} text-foreground-secondary`);
        back.type = 'button';
        back.append(icon('chevron-left', 'size-icon-sm'), el('span', '', field.label));
        back.addEventListener('click', fields);
        panel.append(back);
        field.options.forEach((option) => menuRow(panel, option.label, { checked: state[field.key] === option.id, run: () => { api.close(); state[field.key] = option.id; render(); } }));
      };
      fields();
    },
    { label: 'Add a filter' },
  );
  const chips = FILTER_FIELDS.filter((field) => state[field.key] !== 'all').map((field) => {
    const option = field.options.find((o) => o.id === state[field.key]);
    const chip = button(SECONDARY, 'h-control-sm pl-2 pr-1', [el('span', 'text-foreground-tertiary', field.label), el('span', '', option?.label ?? ''), icon('x', 'shrink-0 size-icon-sm text-foreground-tertiary')], `Remove filter ${field.label}`);
    chip.addEventListener('click', () => { state[field.key] = 'all'; render(); });
    return chip;
  });
  line.append(add, ...chips);
  if (chips.length > 0) {
    const clear = el('button', 'type-body text-link hover:underline', 'Clear filters');
    clear.type = 'button';
    clear.addEventListener('click', () => { state.platform = 'all'; state.group = 'all'; render(); });
    line.append(clear);
  }
  return line;
}

/** The toolbar: filters on the left, then the count, the saved view and More. Add competitor is in the top bar. */
function toolbar(tab, count) {
  const section = el('section', 'bg-background -mx-3 -my-2 px-3 py-2 md:-mx-4 md:px-4 lg:-mx-5 lg:px-5 sticky top-topbar z-(--z-sticky)');
  section.setAttribute('aria-label', 'Competitors filters and actions');
  const wrap = el('div', '@container flex min-w-0 flex-col gap-2');
  wrap.append(el('h1', 'sr-only outline-none', 'Competitors'));
  const row = el('div', 'flex w-full max-w-full min-w-0 flex-wrap items-center gap-x-4 gap-y-2');
  const left = el('div', 'relative flex flex-wrap items-center gap-x-3 gap-y-2');
  if (tab !== 'seo') {
    const compareOptions = [{ id: 'previous', label: 'vs previous period' }, { id: 'off', label: 'No comparison' }];
    const compare = createSelect({ name: 'Compare with', options: compareOptions, get: () => (state.compare ? 'previous' : 'off'), set: (v) => { state.compare = v === 'previous'; render(); } });
    compare.trigger.classList.replace('h-control', 'h-control-sm');
    compare.trigger.classList.replace('px-3', 'px-2');
    const cell = el('div', 'w-48 shrink-0');
    cell.append(compare.trigger);
    left.append(filterBar(), cell);
  } else left.append(el('p', 'type-meta', 'Search rankings are not AI answers, so the platform, branded and group filters do not apply here.'));
  const right = el('div', 'ml-auto flex min-h-control-sm max-w-full flex-wrap items-center gap-3');
  const view = button(SECONDARY, 'h-control-sm px-2 max-w-full min-w-0 shrink', [el('span', 'text-foreground-tertiary', 'View'), el('span', 'block min-w-0 truncate max-w-48', 'Default'), icon('chevron-down', 'shrink-0 size-icon-sm')], 'Saved view: Default');
  view.dataset.previewNote = 'Saved views are turned off in this preview';
  const more = button(SECONDARY, 'size-control-sm px-0', [icon('ellipsis', 'shrink-0 size-icon-sm')], 'More actions');
  more.dataset.previewNote = 'More actions are turned off in this preview';
  right.append(document.createTextNode(`${count} tracked ${count === 1 ? 'competitor' : 'competitors'}`), view, more);
  row.append(left, right);
  wrap.append(row);
  section.append(wrap);
  return section;
}

function tabs(active) {
  const bar = el('div', 'relative flex gap-6 scrollbar-none max-w-full overflow-x-auto border-b border-border');
  bar.setAttribute('role', 'tablist');
  bar.setAttribute('aria-label', 'Competitor views');
  TABS.forEach(([id, label]) => {
    const on = id === active;
    const link = el('a', `inline-flex h-tab shrink-0 cursor-pointer items-center gap-1.5 border-b-2 ${on ? 'border-primary type-body-strong text-primary-text' : 'border-transparent type-body text-foreground-secondary hover:text-foreground'} focus-visible:focus-ring-inset`);
    // The label is laid twice, once in the heavy weight and hidden, so the tab keeps its width when it is chosen
    const words = el('span', 'grid');
    words.append(el('span', 'col-start-1 row-start-1', label), el('span', 'invisible col-start-1 row-start-1 type-body-strong', label));
    link.append(words);
    link.href = id === 'competitors' ? '#/competitors' : `#/competitors/${id}`;
    link.setAttribute('role', 'tab');
    link.setAttribute('aria-selected', String(on));
    bar.append(link);
  });
  return bar;
}

function render() {
  disposeCharts();
  const tab = tabFromRoute();
  const d = data();
  data.cache = d;
  const body = { competitors: () => competitorsTab(d), mentions: () => metricTab(d, 'mentions'), citations: () => metricTab(d, 'citations'), sov: () => metricTab(d, 'sov'), visibility: () => visibilityTab(d), seo: () => seoTab(d) }[tab]();
  view.replaceChildren(toolbar(tab, d.entities.length - 1), tabs(tab), body);
}

mountTopBarActions('competitors', () => [
  topBarMenuButton('plus', 'Add competitor', [{ iconName: 'plus', label: 'Add competitor', run: () => ui.toast({ title: 'Adding a competitor is turned off in this preview', tone: 'info' }) }], { primary: true }),
]);

// Only on its own page: render() clears every chart of every page (disposeCharts), so drawing while the scripts load
// wiped the charts of the page the person opened (AI visibility, Citations)
if (location.hash.startsWith('#/competitors')) render();
window.addEventListener('hashchange', () => {
  if (location.hash.startsWith('#/competitors')) render();
});
