/* global document */
/**
 * Cards of the AI visibility Overview, first half: the headline row, the trend, the outcome split and the
 * competitor cards. Each builder takes the page context `{ model, scope, compare }` and returns a card (or null when
 * the card cannot exist for the scope). Card keys are those of the layout catalog (src/lib/layouts/catalog.ts);
 * `ai.visibility_split` is new.
 */
import { formatInteger } from './vendor/format/number.js';
import { MEASURES, PLATFORMS, WEEK_LABELS, aggregateFor, entitiesFor, gapFor, platformOf, seriesFor, sovWeeks, trafficFor } from './aiov-data.js';
import { chartHost, MARKER_PATHS, MARKER_SHAPES, mountChart } from './aiov-charts.js';
import { ghostTrend, richLineOption, richShareAreaOption, ringsOption } from './aiov-rich.js';
import { HEAT_METRICS, setScope } from './aiov-controls.js';
import { CARD_INFO, MEASURE_INFO } from './aiov-info.js';
import { barList, cardFrame, countsText, el, emptyBody, engineName, infoButton, insufficient, insufficientText, pct0, plural, platformLabel, shareCountsText, sparkline, stackedRows, tableToggle, valueText } from './aiov-parts.js';
import { wilsonInterval } from './vendor/stats/index.js';

const ENGINE_TOKEN = { chatgpt_web: 'chart-1', gemini_web: 'chart-2', google_ai_mode: 'chart-3', google_ai_overview: 'chart-4' };
export const OUTCOME_SEGMENTS = [
  { key: 'both', label: 'Mentioned and cited', token: 'seq-6' },
  { key: 'mentionedOnly', label: 'Mentioned only', token: 'seq-4' },
  { key: 'citedOnly', label: 'Cited only', token: 'seq-3' },
  { key: 'neither', label: 'Neither', token: 'chart-bar-neutral' },
];

/** Outcome shares for the platform in scope, or the equal-weight average of the platforms for All platforms. */
function outcomesFor(model) {
  const rows = model.codes.map((code) => ({ code, aggregate: aggregateFor(model, code) })).filter(({ aggregate }) => aggregate.enough);
  return rows.map(({ code, aggregate }) => ({
    code,
    shares: OUTCOME_SEGMENTS.map((segment) => aggregate.outcomes[segment.key]),
    counts: OUTCOME_SEGMENTS.map((segment) => aggregate.outcomeCounts[segment.key]),
    observations: aggregate.observations,
  }));
}

function averageShares(rows) {
  if (rows.length === 0) return null;
  return OUTCOME_SEGMENTS.map((_, index) => rows.reduce((sum, row) => sum + row.shares[index], 0) / rows.length);
}

// -------------------------------------------------------------------------------------------------
// Headline: the AI Visibility hero and eight tiles

const TILE_LAYOUT = ['mention', 'sov', 'citation', 'position', 'recommendation', 'sentiment', 'prompts', 'traffic'];

/**
 * What stands behind a number, for its tooltip and for screen readers (R1): the counts, or which platforms an average
 * covers. It is not printed on the card, which keeps the label, the value and the trend.
 */
function detailOf(cell, ctx) {
  if (cell.state !== 'ok') return cell.state === 'unavailable' ? cell.reason ?? '' : insufficientText(cell) === 'Too few' ? 'Too few answers for a rate' : `${insufficientText(cell)}, too few for a rate`;
  if (ctx.scope.platform === 'all') {
    // Share of voice names each platform's own counts: an average of shares has no pooled count (R3)
    if (cell.measure === 'sov') return shareCountsText(cell).replace(/^a/, 'A');
    return `Average of ${cell.used} platforms: ${cell.platforms.map((code) => engineName(code)).join(', ')}`;
  }
  return countsText(cell);
}

/** The one short line a tile may carry: why it has no value, or that it is sample data. */
function noteOf(cell) {
  if (cell.state === 'unavailable') return 'Not classified';
  if (cell.state !== 'ok') return 'Too few answers';
  return MEASURES[cell.measure].sample ? 'Sample data' : null;
}

function tileNode({ label, info, cell, ctx, series, plain, measure }) {
  const node = el('div', 'bg-surface px-4 py-3 flex flex-col justify-between gap-1 min-w-0');
  // The label and its info button share one row; the label gives way (it truncates), the button never leaves the tile
  const head = el('div', 'flex items-center justify-between gap-1 min-w-0');
  // A long label wraps to a second line instead of being cut, so the button always has its room
  head.append(el('span', 'type-label text-foreground-secondary min-w-0 line-clamp-2', label));
  if (info) {
    const button = infoButton(label, info);
    button.classList.add('-my-1.5', '-mr-1.5');
    head.append(button);
  }
  node.append(head);
  const row = el('div', 'flex items-center justify-between gap-3 min-w-0');
  const missing = !plain && cell.state !== 'ok';
  const value = el('span', `type-metric num ${missing ? 'text-foreground-tertiary' : 'text-foreground'}`, plain ? plain.value : valueText(cell));
  const detail = plain ? plain.detail : detailOf(cell, ctx);
  if (detail) {
    value.dataset.tip = detail;
    value.append(el('span', 'sr-only', `, ${detail}`));
  }
  row.append(value);
  if (series && series.filter((point) => point !== null).length > 1) {
    const trend = el('div', 'w-14 shrink-0');
    trend.append(sparkline(series, { token: 'chart-1', height: 22 }));
    row.append(trend);
  }
  node.append(row);
  const note = plain ? plain.note : noteOf(cell);
  // With one group selected, the project value stands beside it (spec section 4)
  const base = measure && ctx.baseline ? ctx.baseline.shown(measure) : null;
  const baseText = base && base.state === 'ok' && cell.state === 'ok' ? `All groups ${valueText(base)}` : null;
  const line = [note, baseText].filter(Boolean).join(' · ');
  // The line is kept (empty) when there is nothing to say, so a tile has the same height in every scope
  node.append(el('span', 'block min-h-4 type-micro text-foreground-tertiary truncate num', line));
  return node;
}

/**
 * The four outcomes of an answer as one ring with the visibility rate in its middle, and each share beside its name. The
 * counts are in the ring's tooltips; `detail` (what stands behind the number) goes to screen readers and the hover of the ring.
 */
function visibilityRing({ shares, counts, visibility, detail }) {
  if (shares === null) return insufficient('Too few answers');
  const wrap = el('div', 'flex items-center gap-4 min-w-0');
  const label = `AI visibility rate ${valueText(visibility)}: ${OUTCOME_SEGMENTS.map((segment, index) => `${segment.label} ${pct0(shares[index])}`).join(', ')}`;
  const host = chartHost(132, label);
  host.className = 'w-32 shrink-0';
  host.dataset.tip = detail;
  mountChart(host, () => ringsOption({ rows: [{ label: 'AI visibility rate', shares, counts, center: valueText(visibility) }], segments: OUTCOME_SEGMENTS, width: host.clientWidth, height: 132, names: false }), { redrawOnResize: true });
  const legend = el('div', 'flex-1 min-w-0 flex flex-col gap-1');
  OUTCOME_SEGMENTS.forEach((segment, index) => {
    const item = el('span', 'flex items-center gap-1.5 min-w-0 type-table');
    const dot = el('span', 'size-2 shrink-0 rounded-2xs');
    dot.style.background = `var(--${segment.token})`;
    dot.setAttribute('aria-hidden', 'true');
    item.append(dot, el('span', 'truncate text-foreground-secondary', segment.label), el('span', 'ml-auto num text-foreground', pct0(shares[index])));
    legend.append(item);
  });
  wrap.append(host, legend);
  return wrap;
}

export function headlineRow(ctx) {
  const { model } = ctx;
  const grid = el('div', 'grid grid-cols-1 @4xl:grid-cols-12 gap-4');
  grid.dataset.card = 'ai.visibility_split';
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'AI visibility rate (headline)');

  // The hero: a plain rate, with the four outcomes that make it up (decision D1)
  const visibility = model.shown('visibility');
  const hero = el('section', '@4xl:col-span-4 min-w-0 bg-surface border border-border rounded-lg p-4 flex flex-col justify-between gap-3');
  hero.setAttribute('aria-label', 'AI visibility rate');
  const title = el('h2', 'type-section-title', MEASURES.visibility.label);
  // The prompts that contribute: on one platform only those with a valid answer there (one denominator, R12)
  const contributing = ctx.scope.platform === 'all' ? model.prompts.length : aggregateFor(model, ctx.scope.platform).prompts;
  const detail = visibility.state === 'ok' ? `${detailOf(visibility, ctx)}. ${plural(contributing, 'prompt')}, each counted once` : 'Too few answers for a rate';
  const projectValue = ctx.baseline?.shown('visibility');
  const outcomes = outcomesFor(model);
  const shares = ctx.scope.platform === 'all' ? averageShares(outcomes) : outcomes[0]?.shares ?? null;
  // The explanation sits behind an info button, as on every card and tile
  const heading = el('div', 'flex items-center justify-between gap-2 -my-1');
  heading.append(title, infoButton(MEASURES.visibility.label, CARD_INFO['ai.visibility_split']));
  hero.append(
    heading,
    visibilityRing({ shares, counts: ctx.scope.platform === 'all' ? null : outcomes[0]?.counts, visibility, detail }),
    // The project value of a chosen group has a line of its own under the ring, kept (empty) for all groups, so the card never changes height
    el('span', 'block min-h-4 truncate type-micro text-foreground-tertiary num', projectValue?.state === 'ok' ? `All groups ${valueText(projectValue)}` : ''),
    el('span', 'sr-only', detail),
  );

  // The tiles share hairlines: a grid with a 1 px gap on the border color
  const strip = el('section', '@4xl:col-span-8 min-w-0 border border-border rounded-lg overflow-hidden bg-border grid grid-cols-2 @2xl:grid-cols-4 gap-px');
  strip.setAttribute('aria-label', 'Key numbers');
  const cell = (measure) => model.shown(measure);
  const tiles = {
    mention: () => tileNode({ label: MEASURES.mention.label, info: MEASURE_INFO.mention, cell: cell('mention'), ctx, measure: 'mention', series: seriesFor(model, 'mention', ctx.scope.platform) }),
    sov: () => tileNode({ label: MEASURES.sov.label, info: MEASURE_INFO.sov, cell: cell('sov'), ctx, measure: 'sov', series: seriesFor(model, 'sov', ctx.scope.platform) }),
    citation: () => tileNode({ label: MEASURES.citation.label, info: MEASURE_INFO.citation, cell: cell('citation'), ctx, measure: 'citation', series: seriesFor(model, 'citation', ctx.scope.platform) }),
    position: () => tileNode({ label: 'Mention position', info: MEASURE_INFO.position, cell: cell('position'), ctx, measure: 'position', series: seriesFor(model, 'position', ctx.scope.platform) }),
    recommendation: () => tileNode({ label: 'Recommendation rate', info: MEASURE_INFO.recommendation, cell: cell('recommendation'), ctx, measure: 'recommendation', series: seriesFor(model, 'recommendation', ctx.scope.platform) }),
    sentiment: () => {
      const sentiment = cell('sentiment');
      const node = tileNode({ label: 'Sentiment', info: MEASURE_INFO.sentiment, cell: sentiment, ctx, measure: 'sentiment', series: seriesFor(model, 'sentiment', ctx.scope.platform) });
      return node;
    },
    prompts: () => {
      const kind = { exclude: 'core prompts, not branded', include: 'core and branded prompts', only: 'branded prompts' }[ctx.scope.branded];
      const where = ctx.scope.group === 'all' ? kind : `${kind}, in ${ctx.scope.group.split(':')[1]}`;
      const withAnswers = ctx.scope.platform === 'all' ? null : aggregateFor(model, ctx.scope.platform).prompts;
      return tileNode({ label: 'Prompts', info: MEASURE_INFO.prompts, ctx, plain: { value: formatInteger(model.prompts.length), detail: withAnswers === null ? where : `${where}. ${withAnswers} with answers on ${engineName(ctx.scope.platform)}`, note: null } });
    },
    traffic: () => {
      const traffic = trafficFor(model);
      const measured = !traffic.unavailable;
      return tileNode({ label: 'AI traffic', info: MEASURE_INFO.traffic, ctx, plain: { value: measured ? formatInteger(traffic.total) : 'Not known', detail: measured ? `Visits from ${traffic.sources.map((source) => source.name).join(' and ')}, last 28 days` : 'Google Analytics cannot tell visits from this platform apart from Google organic', note: null } });
    },
  };
  TILE_LAYOUT.forEach((key) => strip.append(tiles[key]()));
  grid.append(hero, strip);
  return grid;
}

// -------------------------------------------------------------------------------------------------
// Trend: the metric over the eight weekly runs, a line per platform

const METRIC_TABS = HEAT_METRICS.map((key) => ({ key, label: MEASURES[key].short }));

export function segmented(items, current, onPick, label) {
  // On a phone the four options can be wider than the card: the control then scrolls inside itself, not the card
  const group = el('div', 'flex w-fit max-w-full overflow-x-auto');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  items.forEach((item) => {
    const pressed = item.key === current;
    // The app's segmented control: connected, each segment with its own border, the chosen one drawn in the primary tint
    const button = el('button', `inline-flex h-control-sm shrink-0 items-center justify-center gap-1.5 border px-2 whitespace-nowrap not-first:-ml-px first:rounded-l-md last:rounded-r-md ${pressed ? 'relative border-primary-border bg-primary-subtle text-primary-text type-body-strong' : 'border-border bg-surface type-body text-foreground-secondary hover:bg-surface-hover hover:text-foreground'}`, item.label);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(pressed));
    button.addEventListener('click', () => onPick(item.key));
    group.append(button);
  });
  return group;
}

/**
 * Puts the weekly counts of Share of voice on the lines of the trend card: a platform's value is its own x over y (n/a under 4 brand
 * mentions), the Average's is the mean of the platforms that have a share. Replaces each line's values; returns, for each line name,
 * the words of each week (`{ text, detail, cell }`, see `sovWeekText`), `null` for a week with no share.
 */
function sovTrendNotes(model, lines) {
  const weeks = sovWeeks(model, entitiesFor(model));
  const notes = {};
  for (const line of lines) {
    const weekly = weeks.map((week) => {
      if (line.code === 'all') return { value: week.shares[0], words: week.shares[0] === null ? null : sovWeekText(week, 0, week.shares[0], true) };
      const part = week.platforms.find((platform) => platform.code === line.code);
      if (part === undefined || part.y < 4) return { value: null, words: null };
      const value = part.counts[0] / part.y;
      return { value, words: sovWeekText({ platforms: [part] }, 0, value, false) };
    });
    line.values = weekly.map((entry) => entry.value);
    notes[line.name] = weekly.map((entry) => entry.words);
  }
  return notes;
}

export function trendCard(ctx) {
  const { model, scope } = ctx;
  const measure = scope.metric;
  const codes = model.codes;
  const lines = codes.map((code) => ({ name: engineName(code), code, token: scope.platform === 'all' ? ENGINE_TOKEN[code] : 'chart-1', values: seriesFor(model, measure, code) })).filter((line) => line.values.some((value) => value !== null));
  if (scope.platform === 'all') lines.push({ name: 'Average', code: 'all', token: 'chart-other', dashed: true, width: 1.5, values: seriesFor(model, measure, 'all') });
  // Share of voice is counted (D17): each platform's week is its own x of y brand mentions and the Average is the mean of those
  // shares (R3), the same weekly counts as Share of voice over time, so the two cards agree. `notes[line name][week]` says them.
  const notes = measure === 'sov' ? sovTrendNotes(model, lines) : null;
  const one = scope.platform !== 'all' ? model.cells[measure][scope.platform] : null;
  let band = null;
  if (one?.state === 'ok' && lines[0]) {
    // The Wilson interval of the current window (R8) as a band around the current weeks; the earlier weeks have no counts here
    const interval = wilsonInterval(one.counts.k, one.counts.n);
    if (interval) {
      const half = (interval.high - interval.low) / 2;
      band = {
        low: lines[0].values.map((value, week) => (value === null || week < 4 ? null : Math.max(0, value - half))),
        high: lines[0].values.map((value, week) => (value === null || week < 4 ? null : Math.min(1, value + half))),
      };
    }
  }
  const state = { view: 'chart' };
  const body = el('div', 'flex flex-col gap-3');
  let dispose = null;
  const draw = () => {
    dispose?.();
    dispose = null;
    body.replaceChildren();
    if (lines.length === 0) return body.append(ghostTrend({ title: 'No rate yet', text: 'These prompts have fewer than 4 valid answers on this platform. The line appears when they have.', height: 284 }));
    if (state.view === 'table') {
      const table = el('table', 'w-full type-table');
      const head = el('thead');
      const headRow = el('tr', 'bg-surface-subtle h-row-compact');
      headRow.append(el('th', 'px-3 text-left type-label', 'Week of'), ...lines.map((line) => el('th', 'px-3 text-right type-label whitespace-nowrap', line.name)));
      head.append(headRow);
      const tbody = el('tbody');
      WEEK_LABELS.forEach((week, index) => {
        const row = el('tr', 'h-row-compact border-t border-border-subtle');
        row.append(el('th', 'px-3 text-left font-normal text-foreground', week), ...lines.map((line) => el('td', 'px-3 text-right num', line.values[index] === null ? 'Not known' : notes?.[line.name]?.[index]?.cell ?? `${(line.values[index] * 100).toFixed(1)}%`)));
        tbody.append(row);
      });
      table.append(head, tbody);
      return body.append(table);
    }
    const host = chartHost(284, `${MEASURES[measure].label} over the last 8 weekly runs, ${lines.map((line) => line.name).join(', ')}`);
    body.append(host);
    // With Share of voice a tooltip row says the x of y brand mentions behind the percent, and the Average's row a line with each platform's
    const tooltipRows = notes === null ? undefined : (list) => list.filter((param) => param.seriesId?.startsWith('line-')).map((param) => {
      const words = notes[param.seriesName]?.[param.dataIndex];
      return { color: param.color, name: param.seriesName, value: param.value === null ? 'Not known' : words?.text ?? `${(param.value * 100).toFixed(1)}%`, detail: words?.detail };
    });
    dispose = mountChart(host, () => richLineOption({ labels: WEEK_LABELS, lines, band, boundary: ctx.compare ? WEEK_LABELS[4] : undefined, tooltipRows }));
    const legend = el('div', 'flex flex-wrap gap-x-4 gap-y-1');
    lines.forEach((line, position) => {
      const item = el('span', 'inline-flex items-center gap-1.5 type-meta num');
      // A line drawn with markers shows its marker shape in the legend; the dashed Average keeps its line
      let swatch;
      if (line.dashed) {
        swatch = el('span', 'w-3 h-0.5 rounded-full opacity-70');
        swatch.style.background = `var(--${line.token})`;
      } else {
        swatch = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        swatch.setAttribute('viewBox', '0 0 8 8');
        swatch.setAttribute('width', '8');
        swatch.setAttribute('height', '8');
        swatch.setAttribute('class', 'shrink-0');
        swatch.setAttribute('aria-hidden', 'true');
        swatch.style.fill = `var(--${line.token})`;
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', MARKER_PATHS[MARKER_SHAPES[position % MARKER_SHAPES.length]]);
        swatch.append(path);
      }
      const latest = line.values[line.values.length - 1];
      item.append(swatch, `${line.name} ${latest === null ? 'Not known' : pct0(latest)}`);
      legend.append(item);
    });
    body.append(legend);
  };
  const tools = [
    segmented(METRIC_TABS, measure, (key) => setScope({ metric: key }), 'Metric'),
    tableToggle(() => {
      state.view = state.view === 'chart' ? 'table' : 'chart';
      draw();
      return state.view === 'table';
    }),
  ];
  draw();
  return cardFrame({
    key: 'ai.rate_trend_by_engine',
    title: `${MEASURES[measure].label} over time`,
    meta: scope.platform === 'all' ? 'a line per platform, with their average' : `${engineName(scope.platform)}, with its 95% interval`,
    tools,
    body,
  });
}

// -------------------------------------------------------------------------------------------------
// Outcome split per platform

export function outcomeCard(ctx) {
  const { model } = ctx;
  const rows = outcomesFor(model);
  if (rows.length === 0) return cardFrame({ key: 'ai.outcome_mix', title: 'Outcome split by platform', body: emptyBody('No rate yet', 'These prompts have too few valid answers.') });
  // One 100% bar per platform with its visibility rate (mentioned or cited, 100% minus "neither") on the right and the
  // shares inside the segments; the Table view and the hover carry the exact counts
  const neither = OUTCOME_SEGMENTS.findIndex((segment) => segment.key === 'neither');
  const bars = rows.map((row) => ({ label: platformLabel(row.code), shares: row.shares, counts: row.counts, note: `${formatInteger(row.counts.reduce((a, b) => a + b, 0))} answers`, headline: pct0(1 - row.shares[neither]) }));
  const body = stackedRows({ rows: bars, segments: OUTCOME_SEGMENTS, inline: true });
  return cardFrame({
    key: 'ai.outcome_mix',
    title: 'Outcome split by platform',
    meta: ctx.scope.platform === 'all' ? null : engineName(ctx.scope.platform),
    body,
    table: {
      columns: ['Platform', ...OUTCOME_SEGMENTS.map((segment) => segment.label), 'Valid answers'],
      rows: rows.map((row) => {
        const total = row.counts.reduce((a, b) => a + b, 0);
        return [platformLabel(row.code), ...row.counts.map((count, index) => `${pct0(row.shares[index])} (${formatInteger(count)} / ${formatInteger(total)})`), formatInteger(total)];
      }),
    },
  });
}

// -------------------------------------------------------------------------------------------------
// Competitors: share of voice, share of voice over time, the gap

function entityLabel(entity) {
  return entity.own ? `${entity.name} (you)` : entity.name;
}

/**
 * The names the answers present that no tracked entity claims, with sample weights of the tracked mentions and of the
 * recommendations (a fixture: the real card reads them from the API, `GET ai/brands/leaders`).
 */
const OTHER_BRANDS = [
  ['Palo Alto Networks', 0.22, 0.3],
  ['Arctic Wolf', 0.18, 0.24],
  ['Sophos', 0.15, 0.2],
  ['Rapid7', 0.12, 0.18],
  ['Secureworks', 0.1, 0.15],
  ['Tata Communications', 0.08, 0.12],
  ['Sequretek', 0.06, 0.1],
  ['Quick Heal', 0.05, 0.08],
  ['Trend Micro', 0.04, 0.06],
  ['IBM Security', 0.03, 0.05],
];
/** Sample share of each tracked brand's mentions that recommend it, you first. */
const RECOMMENDED_OF_MENTIONS = [0.34, 0.41, 0.3, 0.27, 0.22, 0.2, 0.18];
const TOP_BRANDS = 10;

/** Every brand the answers present, most first, with the total the shares are of. `null` when no share can be told. */
function brandLeaders(model, measure) {
  const entities = entitiesFor(model);
  if (entities[0].sov === null) return null;
  const base = entities[0].answersOfTracked;
  const counted = [
    ...entities.map((entity, index) => ({ name: entity.name, own: entity.own, token: entity.token, count: measure === 'mentions' ? entity.answers : Math.round(entity.answers * RECOMMENDED_OF_MENTIONS[index % RECOMMENDED_OF_MENTIONS.length]) })),
    ...OTHER_BRANDS.map(([name, mentions, recommended]) => ({ name, own: false, token: null, count: Math.round(base * (measure === 'mentions' ? mentions : recommended * 0.5)) })),
  ]
    .filter((brand) => brand.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const total = counted.reduce((sum, brand) => sum + brand.count, 0);
  return { ranked: counted.map((brand, index) => ({ ...brand, rank: index + 1, share: brand.count / total })), total };
}

/** Top mentioned brands and Top recommended brands: ten brands, you added under them with your place when outside the ten. */
function topBrandsCard(ctx, { key, title, measure, what, empty }) {
  const leaders = brandLeaders(ctx.model, measure);
  if (leaders === null || leaders.ranked.length === 0) return cardFrame({ key, title, body: emptyBody('No rate yet', empty) });
  const shown = leaders.ranked.slice(0, TOP_BRANDS);
  const own = leaders.ranked.find((brand) => brand.own);
  if (own && !shown.includes(own)) shown.push(own);
  const rows = shown.map((brand) => ({
    label: brand.own ? `${brand.name} (you)` : brand.name,
    onClick: brand.own || brand.token === null ? undefined : (opener) => ctx.openCompetitor?.(brand.name.toLowerCase(), opener),
    value: brand.share,
    strong: brand.own,
    token: brand.token ?? 'chart-bar-neutral',
    barToken: brand.token ?? 'chart-bar-neutral',
    note: brand.own && brand.rank > TOP_BRANDS ? `place ${brand.rank}` : undefined,
    tip: `${brand.name}: ${pct0(brand.share)}, ${what} in ${formatInteger(brand.count)} of ${formatInteger(leaders.total)}, place ${brand.rank} of ${leaders.ranked.length}`,
  }));
  const mentions = measure === 'mentions';
  return cardFrame({
    key,
    title,
    meta: `of ${formatInteger(leaders.total)} ${mentions ? 'brand mentions' : 'recommendations'}`,
    body: barList(rows, { always: true }),
    table: {
      columns: ['Brand', mentions ? 'Share of brand mentions' : 'Share of recommendations', mentions ? 'Answers mentioning' : 'Answers recommending'],
      rows: leaders.ranked.slice(0, TOP_BRANDS + 1).map((brand) => [brand.own ? `${brand.name} (you)` : brand.name, pct0(brand.share), `${formatInteger(brand.count)} of ${formatInteger(leaders.total)}`]),
    },
  });
}

export const topMentionedCard = (ctx) => topBrandsCard(ctx, { key: 'ai.top_mentioned_brands', title: 'Top mentioned brands', measure: 'mentions', what: 'mentioned', empty: 'Too few answers on this platform.' });
export const topRecommendedCard = (ctx) => topBrandsCard(ctx, { key: 'ai.top_recommended_brands', title: 'Top recommended brands', measure: 'recommendations', what: 'recommended', empty: 'No answer recommends a brand in this scope.' });

/**
 * One brand's week with the brand mentions behind the share (D17). `text` is the tooltip row ("40.0%, 8 of 20 brand mentions"),
 * `detail` a line below it, only for All platforms: the x of y of each platform that has a share, which the average has no
 * count of its own to replace (R3). `cell` says all of it in one line, for the Table view. A week with no mention is n/a.
 */
function sovWeekText(week, index, share, all) {
  if (share === null) {
    const words = week.platforms.some((platform) => platform.y > 0) ? `too few brand mentions (${week.platforms.map((platform) => platform.y).join(' and ')})` : 'Not known';
    return { text: words, detail: null, cell: words };
  }
  const percent = `${(share * 100).toFixed(1)}%`;
  if (!all) {
    const [only] = week.platforms;
    const text = `${percent}, ${formatInteger(only.counts[index])} of ${formatInteger(only.y)} brand mentions`;
    return { text, detail: null, cell: text };
  }
  const rated = week.platforms.filter((platform) => platform.y >= 4);
  const counts = rated.map((platform) => `${engineName(platform.code)} ${formatInteger(platform.counts[index])} of ${formatInteger(platform.y)}`).join(' and ');
  return { text: percent, detail: `Brand mentions: ${counts}`, cell: `${percent}, average of ${rated.length} platforms, each counting once. Brand mentions: ${counts}` };
}

export function sovOverTimeCard(ctx) {
  const entities = entitiesFor(ctx.model);
  if (entities[0].sov === null) return cardFrame({ key: 'ai.sov_over_time', title: 'Share of voice over time', body: emptyBody('No rate yet', 'Too few answers on this platform.') });
  const weeks = sovWeeks(ctx.model, entities);
  const all = ctx.scope.platform === 'all';
  // The tooltip and the Table view say each brand's x of y brand mentions beside its share, the same words
  const textOf = (week, index) => sovWeekText(week, index, week.shares[index], all);
  // At most six layers (15-data-visualization.md section 4.1): you and the next five brands, and the rest together as Other
  const MAX_LAYERS = 6;
  const layers = entities.slice(0, MAX_LAYERS).map((entity, index) => ({ name: entityLabel(entity), token: entity.token, values: weeks.map((week) => week.shares[index]), alpha: entity.own ? 0.95 : 0.55, notes: weeks.map((week) => textOf(week, index)) }));
  if (entities.length > MAX_LAYERS) {
    const rest = entities.slice(MAX_LAYERS).map((_, at) => at + MAX_LAYERS);
    const other = weeks.map((week) => (rest.every((index) => week.shares[index] === null) ? null : rest.reduce((sum, index) => sum + (week.shares[index] ?? 0), 0)));
    layers.push({ name: `Other (${rest.length} brands)`, token: 'chart-other', values: other, alpha: 0.4, notes: other.map((value) => ({ text: value === null ? 'Not known' : `${(value * 100).toFixed(1)}%`, detail: null })) });
  }
  const state = { view: 'chart' };
  const body = el('div', 'flex flex-col');
  let dispose = null;
  const draw = () => {
    dispose?.();
    dispose = null;
    body.replaceChildren();
    if (state.view === 'table') {
      const table = el('table', 'w-full type-table');
      const head = el('thead');
      const headRow = el('tr', 'bg-surface-subtle h-row-compact');
      headRow.append(el('th', 'px-3 text-left type-label', 'Week of'), ...entities.map((entity) => el('th', 'px-3 text-left type-label whitespace-nowrap', entity.name)));
      head.append(headRow);
      const tbody = el('tbody');
      WEEK_LABELS.forEach((label, week) => {
        const row = el('tr', 'h-row-compact border-t border-border-subtle');
        row.append(el('th', 'px-3 text-left font-normal text-foreground', label), ...entities.map((_, index) => el('td', 'px-3 text-left num', weeks[week].shares[index] === null ? 'Not known' : layers[index].notes[week].cell)));
        tbody.append(row);
      });
      table.append(head, tbody);
      const scroller = el('div', 'overflow-x-auto');
      scroller.append(table);
      return body.append(scroller);
    }
    const host = chartHost(240, `Share of voice of ${entities.map((entity) => entity.name).join(', ')} over the last 8 weekly runs`);
    dispose = mountChart(host, () => richShareAreaOption({ labels: WEEK_LABELS, layers }));
    const legend = el('div', 'mt-3 flex flex-wrap gap-x-4 gap-y-1');
    layers.forEach((layer) => {
      const item = el('span', 'inline-flex items-center gap-1.5 type-meta');
      const dot = el('span', 'size-2 rounded-full');
      dot.style.background = `var(--${layer.token})`;
      item.append(dot, layer.name);
      legend.append(item);
    });
    body.append(host, legend);
  };
  const toggle = tableToggle(() => {
    state.view = state.view === 'chart' ? 'table' : 'chart';
    draw();
    return state.view === 'table';
  });
  draw();
  return cardFrame({ key: 'ai.sov_over_time', title: 'Share of voice over time', meta: all ? `average of ${entities[0].platforms} platforms, stacked to 100%` : 'stacked to 100%', tools: [toggle], body });
}

export function gapCard(ctx) {
  const gaps = gapFor(ctx.model).filter((entry) => entry.gap !== null).sort((a, b) => b.lost - a.lost);
  if (gaps.length === 0) return cardFrame({ key: 'ai.lost_to_competitor', title: 'Lost to competitor', body: emptyBody('No rate yet', 'Too few answers on this platform.') });
  const table = el('table', 'w-full type-table');
  const head = el('thead');
  const headRow = el('tr', 'border-t border-border-subtle bg-surface-subtle h-row-header');
  ['Competitor', 'They lead', 'You lead'].forEach((text, index) => {
    const th = el('th', `px-3 ${index === 0 ? 'pl-4 text-left' : 'text-right'} ${index === 2 ? 'pr-4' : ''} type-label whitespace-nowrap`, text);
    th.scope = 'col';
    headRow.append(th);
  });
  head.append(headRow);
  const body = el('tbody');
  gaps.forEach((entry) => {
    const tr = el('tr', 'h-row-compact border-t border-border-subtle');
    const name = el('th', 'pl-4 pr-3 text-left font-normal text-foreground whitespace-nowrap');
    name.scope = 'row';
    // The name opens the competitor drawer; a count opens it on the prompts behind that count
    const open = el('button', 'inline-flex items-center gap-2 rounded-sm hover:underline focus-visible:underline outline-none');
    open.type = 'button';
    open.setAttribute('aria-label', `Open ${entry.name}`);
    const dot = el('span', 'size-2 rounded-full');
    dot.style.background = `var(--${entry.token})`;
    open.append(dot, entry.name);
    open.addEventListener('click', () => ctx.openCompetitor?.(entry.id, open));
    name.append(open);
    const countCell = (kind, count, extra = '') => {
      const cell = el('td', `px-3 text-right num ${extra}`);
      const button = el('button', 'rounded-sm hover:underline focus-visible:underline outline-none');
      button.type = 'button';
      button.textContent = `${formatInteger(count)} of ${formatInteger(entry.compared)}`;
      button.setAttribute('aria-label', `${kind === 'they' ? `Prompts where ${entry.name} leads` : 'Prompts where you lead'}: ${formatInteger(count)} of ${formatInteger(entry.compared)}`);
      button.addEventListener('click', () => ctx.openCompetitor?.(entry.id, button, { lead: kind }));
      cell.append(button);
      return cell;
    };
    tr.append(name, countCell('they', entry.lost), countCell('you', entry.ahead, 'pr-4'));
    body.append(tr);
  });
  table.append(head, body);
  const wrap = el('div', 'overflow-x-auto');
  wrap.append(table);
  return cardFrame({
    key: 'ai.lost_to_competitor',
    title: 'Lost to competitor',
    meta: 'prompts, on the same answers',
    body: wrap,
    flush: true,
  });
}

export { PLATFORMS, platformOf };
