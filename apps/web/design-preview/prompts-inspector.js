/* global document, window, echarts */
/**
 * The prompt inspector (23 section 4.2, 24 section 9.5): 440 px, with the tabs Latest, History, Citations,
 * Competitors, Stats and Notes. The Explorer tells it where a prompt sits in the list; everything else comes from
 * the prompt's own counts.
 */
import { formatInteger, formatInterval, formatSampleCount } from './vendor/format/number.js';
import { rateState, wilsonInterval } from './vendor/stats/index.js';
import { COMPETITORS, ENGINES, NOT_CLASSIFIED, OWN, OWN_DOMAIN, absenceOf, absenceSentence, linkedKeywordOf, relatedKeywordsOf, PROMPT_BY_ID, TYPE_LABEL, WEEKS, answerFor, averageFor, countsOf, engineOf, observationsOf, measures, rollingCounts, seeded, updatedOf } from './prompts-data.js';
import { initCompareDays } from './prompts-compare.js';
import { NEUTRAL_BADGE, el, insufficient, keywordRow, percent0, plural } from './prompts-parts.js';
import { noteCount, notesTab } from './il-notes.js';
import { noteBadge, openSitePage, promptNotesSubject } from './notes-samples.js';

const ui = window.PreviewUI;
const charts = window.PreviewCharts;
const { $, icon, setSelectValue, engineLogo } = ui;

// -------------------------------------------------------------------------------------------------
// ResponsePreview: one answer, as the Latest tab shows it

function evidenceText(text) {
  const block = el('div', 'type-table text-foreground-secondary whitespace-pre-line line-clamp-6');
  for (const part of text.split(/(\{[^}]+\}|\[\d\])/)) {
    if (part.startsWith('{')) {
      const name = part.slice(1, -1);
      block.append(el('mark', name === OWN ? 'px-0.5 rounded-xs bg-primary-subtle text-primary-text type-body-strong' : 'px-0.5 rounded-xs bg-neutral-subtle text-foreground', name));
    } else if (/^\[\d\]$/.test(part)) block.append(el('span', 'px-1 rounded-xs bg-neutral-subtle text-neutral-text type-micro', part));
    else block.append(part);
  }
  return block;
}

const fact = (label, value) => {
  const item = el('span', 'flex items-baseline gap-1.5 whitespace-nowrap');
  item.append(el('span', 'text-foreground-tertiary', label), el('span', 'type-body-strong text-foreground', value));
  return item;
};

/** Where an observation came from: a replicate of the run, or the rank check an AI Overview was read from. */
const sourceOf = (observation) => (observation.engine.asked ? `replicate ${observation.replicate}` : 'rank check');

/**
 * The AI Overview card. It is not an answer to the prompt: it is what Google showed for the linked keyword,
 * so the card names the keyword and quotes the overview (QuoteBox, 23 section 5) instead of ranking the brand.
 */
function overviewPreview(prompt, card, header, answer, facts) {
  const linked = linkedKeywordOf(prompt);
  const source = el('p', 'flex flex-wrap gap-x-4 gap-y-1 type-meta');
  source.append(fact('Keyword', linked.keyword), fact('Rank', linked.rank));
  const quote = el('div', 'rounded-md border border-border-subtle bg-surface-subtle p-3 type-table');
  quote.append(evidenceText(answer.text));
  const footer = el('footer', 'flex flex-wrap items-center gap-1.5');
  answer.sources.slice(0, 3).forEach((domain) => footer.append(el('span', NEUTRAL_BADGE, domain)));
  const open = el('button', 'ml-auto h-control-sm px-2 rounded-md border border-border bg-surface flex items-center gap-1.5 whitespace-nowrap type-body-strong text-foreground hover:bg-surface-hover', 'Open evidence');
  open.type = 'button';
  open.dataset.previewNote = 'The evidence viewer';
  footer.append(open);
  card.append(header, source, quote, facts, footer);
  return card;
}

/** ResponsePreview (23 section 5.1): the latest valid observation on one engine. */
function responsePreview(prompt, engine) {
  const card = el('article', 'rounded-lg border border-border bg-surface p-4 flex flex-col gap-2');
  const header = el('header', 'flex items-center gap-2 min-w-0');
  header.append(engineLogo(engine.name), el('h3', 'type-subsection-title', engine.label));
  const latest = observationsOf(prompt).find((observation) => observation.engine.code === engine.code);
  if (!latest) {
    const waiting = engine.asked ? 'Not collected yet. The first answer arrives with the next run.' : 'Not collected yet. Link a keyword to get its Google AI Overview.';
    card.append(header, el('p', 'type-meta', prompt.pending ? waiting : absenceSentence(prompt, engine.code)));
    return card;
  }
  header.append(el('span', 'type-meta num truncate', `${latest.day}, ${latest.time} · ${sourceOf(latest)}`));
  header.append(el('span', 'ml-auto shrink-0 h-badge inline-flex items-center px-2 rounded-sm bg-positive-subtle text-positive-text type-micro', 'Valid'));
  const answer = answerFor(prompt, latest);
  const facts = el('p', 'flex flex-wrap gap-x-4 gap-y-1 type-meta');
  facts.append(fact('Mentioned', latest.mentioned ? 'Yes' : 'No'), fact('Cited', latest.cited ? 'Yes' : 'No'));
  if (!engine.asked) return overviewPreview(prompt, card, header, answer, facts);
  if (answer.rank) facts.append(fact('Rank', `${answer.rank} of ${answer.listed}`));
  else facts.append(fact('Recommended', latest.recommended === null ? 'Not known' : latest.recommended ? 'Yes' : 'No'));
  const footer = el('footer', 'flex flex-wrap items-center gap-1.5');
  answer.sources.slice(0, 3).forEach((domain) => footer.append(el('span', `${NEUTRAL_BADGE}`, domain)));
  if (answer.sources.length > 3) footer.append(el('span', 'h-badge inline-flex items-center px-2 rounded-sm border border-neutral-border bg-surface text-neutral-text type-micro', `+${answer.sources.length - 3}`));
  const open = el('button', 'ml-auto h-control-sm px-2 rounded-md border border-border bg-surface flex items-center gap-1.5 whitespace-nowrap type-body-strong text-foreground hover:bg-surface-hover', 'Open evidence');
  open.type = 'button';
  open.dataset.previewNote = 'The evidence viewer';
  footer.append(open);
  card.append(header, evidenceText(answer.text), facts, footer);
  return card;
}

// -------------------------------------------------------------------------------------------------
// Prompt inspector (23 section 4.2, 440 px)

const inspector = $('#inspector');
let openPromptId = null;
/** What the Explorer knows and the inspector does not: where a prompt sits in the list, and which can be opened. */
let explorer = null;

function inspectorContext(prompt) {
  const updated = prompt.pending ? 'Not collected yet' : `Updated ${updatedOf(prompt).text}`;
  $('[data-inspector-context]', inspector).textContent = `Prompt · ${explorer.positionOf(prompt)} · ${updated}`;
}

/** One cell of the strip above the tabs (components/app/metric/metric-strip.tsx, small): the name, the figure, what stands behind it. */
function stripCell(label, value, note, first) {
  const cell = el('div', `flex min-w-0 flex-col p-3${first ? '' : ' border-l border-border-subtle'}`);
  const dt = el('dt', 'flex min-w-0 items-center gap-1 type-label');
  dt.append(el('span', 'block min-w-0 truncate text-foreground-tertiary', label));
  const dd = el('dd', 'flex min-w-0 flex-col');
  const figure = el('span', 'flex min-w-0 items-baseline gap-2');
  figure.append(value);
  dd.append(figure, el('span', 'block min-w-0 truncate type-meta text-foreground-tertiary', note));
  cell.append(dt, dd);
  return cell;
}

function fillStrip(prompt) {
  // The asked platforms only: Google AI Overview is read from rank checks and has no mention rate of its own here
  const asked = ENGINES.filter((engine) => engine.asked);
  const cells = asked.map((engine, index) => {
    const counts = countsOf(prompt, engine.code, 'mention');
    const status = rateState(counts.n);
    const value = status === 'ok' ? el('span', 'type-metric-sm num shrink-0', percent0(counts.k / counts.n)) : el('span', 'type-metric-sm num shrink-0 text-foreground-tertiary', 'Not known');
    const note = status === 'ok' ? `${formatSampleCount(counts.k, counts.n)} answers` : status === 'insufficient' ? `${plural(counts.n, 'answer')}, too few` : absenceOf(prompt, engine.code).note;
    return stripCell(`${engine.label} mention`, value, note, index === 0);
  });
  const citation = averageFor(prompt, asked.map((engine) => engine.code), 'citation');
  const value = el('span', `type-metric-sm num shrink-0${citation.value === null ? ' text-foreground-tertiary' : ''}`, citation.value === null ? 'Not known' : percent0(citation.value));
  cells.push(stripCell('Citation rate', value, citation.used > 0 ? `average of ${citation.used}` : asked.some((engine) => prompt.engines[engine.code].n > 0) ? 'not enough data' : 'not collected yet', false));
  const strip = $('[data-prompt-kv]', inspector);
  strip.style.gridTemplateColumns = `repeat(${cells.length}, minmax(0, 1fr))`;
  strip.replaceChildren(...cells);
}

/** Yes, no, or "Not known" where the engine's answers are not classified for it (null). */
const yesNo = (value, label) => {
  const cell = el('td', '');
  if (value === null) {
    const none = el('span', 'type-meta', 'Not known');
    none.dataset.tip = `${label}: ${NOT_CLASSIFIED}`;
    cell.append(none);
    return cell;
  }
  const mark = icon(value ? 'check' : 'minus', `inline size-icon-sm ${value ? 'text-foreground' : 'text-foreground-muted'}`);
  cell.append(mark, el('span', 'sr-only', `${label}: ${value ? 'yes' : 'no'}`));
  return cell;
};

function fillHistory(prompt) {
  $('[data-prompt-observations]', inspector).replaceChildren(
    ...observationsOf(prompt)
      .slice(0, 10)
      .map((observation) => {
        const row = el('tr', 'h-row-compact border-t border-border-subtle');
        const first = el('td', 'pl-4');
        const line = el('span', 'flex items-center gap-2 min-w-0');
        line.append(el('span', 'w-12 shrink-0 type-meta num', observation.day), engineLogo(observation.engine.name), el('span', 'truncate', observation.engine.label));
        first.append(line);
        first.dataset.tip = `${observation.day}, ${observation.time} · ${sourceOf(observation)}`;
        const recommended = yesNo(observation.recommended, 'Recommended');
        recommended.classList.add('pr-4');
        row.append(first, yesNo(observation.mentioned, 'Mentioned'), yesNo(observation.cited, 'Cited'), recommended);
        return row;
      }),
  );
  if (observationsOf(prompt).length === 0) {
    const row = el('tr', 'h-row-compact border-t border-border-subtle');
    const cell = el('td', 'px-4 type-meta', 'No answers yet.');
    cell.colSpan = 4;
    row.append(cell);
    $('[data-prompt-observations]', inspector).replaceChildren(row);
  }

  const events = [];
  if (prompt.pending) events.push(['Sep 30', 'plus', `Added to the ${prompt.panel} schedule by Ana Brandt`]);
  if (prompt.versionChanged) events.push([prompt.versionDay, 'git-commit-vertical', `Version ${prompt.version}: wording changed. Charts show a boundary here`]);
  if (prompt.stale) events.push(['Sep 28', 'triangle-alert', 'No valid answer in the weekly run']);
  if (!prompt.pending) events.push(['Aug 31', 'sparkles', 'Gemini reported a new model']);
  if (prompt.panel === 'Core') events.push(['Jun 1', 'lock', 'Added to the core schedule']);
  else if (!prompt.pending) events.push(['Aug 4', 'plus', `Added to the ${prompt.panel} schedule`]);
  $('[data-prompt-events]', inspector).replaceChildren(
    ...events.map(([day, glyph, text]) => {
      const item = el('li', 'min-h-9 px-4 py-2 flex items-center gap-3 border-t border-border-subtle');
      item.append(el('span', 'w-12 shrink-0 type-meta num', day), icon(glyph, 'size-icon shrink-0 text-foreground-tertiary'), el('span', 'min-w-0 type-table', text));
      return item;
    }),
  );
}

function simpleRow(cells) {
  const row = el('tr', 'h-row-compact border-t border-border-subtle');
  row.append(...cells);
  return row;
}

function fillCitations(prompt) {
  const random = seeded(prompt.seed + 301);
  const observed = ENGINES.reduce((sum, engine) => sum + prompt.engines[engine.code].n, 0);
  const own = ENGINES.reduce((sum, engine) => sum + prompt.engines[engine.code].citation, 0);
  $('[data-prompt-citation-scope]', inspector).textContent = `${plural(observed, 'answer')}, all platforms`;
  const domains = [
    { domain: OWN_DOMAIN, role: 'Your site', count: own, page: '/managed-soc-service' },
    { domain: COMPETITORS[0].domain, role: 'Competitor', count: Math.round(observed * (0.2 + random() * 0.35)), page: '/services/managed-soc' },
    { domain: COMPETITORS[1].domain, role: 'Competitor', count: Math.round(observed * (0.1 + random() * 0.25)), page: '/services/cybersecurity' },
    { domain: 'gartner.com', role: 'Third party', count: Math.round(observed * (0.25 + random() * 0.4)), page: '/reviews/market/managed-detection-and-response-services' },
    { domain: 'csoonline.com', role: 'Third party', count: Math.round(observed * (0.15 + random() * 0.3)), page: '/article/managed-soc-buyers-guide' },
    { domain: 'peerspot.com', role: 'Third party', count: Math.round(observed * (0.1 + random() * 0.3)), page: '/categories/managed-security-services' },
    { domain: 'reddit.com', role: 'Third party', count: Math.round(observed * random() * 0.3), page: '/r/cybersecurity' },
  ]
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  const none = (columns, text) => {
    const cell = el('td', 'px-4 type-meta', text);
    cell.colSpan = columns;
    return simpleRow([cell]);
  };
  $('[data-prompt-domains]', inspector).replaceChildren(
    ...(domains.length === 0
      ? [none(3, 'No citations in this period.')]
      : domains.map((entry) => {
          const name = el('td', `pl-4 truncate max-w-40${entry.role === 'Your site' ? ' text-primary-text type-body-strong' : ''}`, entry.domain);
          const role = el('td', '');
          role.append(el('span', entry.role === 'Your site' ? 'h-badge inline-flex items-center px-2 rounded-sm bg-positive-subtle text-positive-text type-micro' : NEUTRAL_BADGE, entry.role));
          return simpleRow([name, role, el('td', 'pr-4 num whitespace-nowrap', `${formatSampleCount(entry.count, observed)} answers`)]);
        })),
  );
  $('[data-prompt-pages]', inspector).replaceChildren(
    ...(domains.length === 0
      ? [none(2, 'No cited pages in this period.')]
      : domains.map((entry) => {
          const page = el('td', 'pl-4 max-w-60');
          page.append(el('span', `block truncate type-mono ${entry.role === 'Your site' ? 'text-primary-text' : 'text-foreground-secondary'}`, `${entry.domain}${entry.page}`));
          return simpleRow([page, el('td', 'pr-4 num', formatInteger(Math.max(1, Math.round(entry.count * 0.7))))]);
        })),
  );
}

function countCell(counts, className) {
  const cell = el('td', `${className} num whitespace-nowrap`);
  const status = rateState(counts.n);
  if (counts.reason) {
    const none = el('span', 'text-foreground-tertiary', 'Not known');
    none.dataset.tip = counts.reason;
    cell.append(none);
  } else if (status === 'none') cell.append(el('span', 'text-foreground-tertiary', 'Not known'));
  else if (status === 'insufficient') cell.append(el('span', 'text-foreground-tertiary', plural(counts.n, 'answer')));
  else cell.textContent = formatSampleCount(counts.k, counts.n);
  return cell;
}

/** Shown first when no keyword is linked: the reason the AI Overview cells are empty, and the way out. */
function linkKeywordRow() {
  const row = el('tr', 'border-t border-border-subtle');
  const cell = el('td', 'px-4 py-2');
  cell.colSpan = 3;
  const line = el('span', 'flex flex-wrap items-center gap-x-3 gap-y-1');
  const link = el('button', 'ml-auto h-control-sm px-2 rounded-md border border-border bg-surface whitespace-nowrap type-body-strong text-foreground hover:bg-surface-hover', 'Link a keyword');
  link.type = 'button';
  link.dataset.previewNote = 'Linking a keyword';
  line.append(el('span', 'type-meta', 'No keyword is linked, so this prompt has no Google AI Overview.'), link);
  cell.append(line);
  row.append(cell);
  return row;
}

function fillCompetitors(prompt) {
  const metric = $('[data-prompt-entity-metric] [aria-checked="true"]', inspector).dataset.value;
  const headRow = el('tr', 'text-left border-t border-border-subtle bg-surface-subtle');
  headRow.append(el('th', 'pl-4 h-row-compact type-label whitespace-nowrap', 'Brand'));
  ENGINES.forEach((engine, i) => {
    const th = el('th', `${i === ENGINES.length - 1 ? 'pr-4 ' : ''}h-row-compact type-label whitespace-nowrap`, engine.label);
    th.dataset.keepCase = '';
    headRow.append(th);
  });
  $('[data-prompt-entities-head]', inspector).replaceChildren(headRow);

  const entities = [
    { name: `${OWN} (you)`, own: true, counts: (code) => countsOf(prompt, code, metric) },
    ...COMPETITORS.map((competitor, c) => ({
      name: competitor.name,
      swatch: competitor.swatch,
      // Roughly half of a competitor's mentions are recommendations in this fixture
      counts: (code) => {
        const mentions = prompt.engines[code].competitors[c];
        if (!measures(code, metric)) return { k: 0, n: 0, observations: prompt.engines[code].n, reason: NOT_CLASSIFIED };
        return { k: metric === 'mention' ? mentions : Math.round(mentions * 0.5), n: prompt.engines[code].n };
      },
    })),
  ];
  $('[data-prompt-entities]', inspector).replaceChildren(
    ...entities.map((entity) => {
      const name = el('td', 'pl-4');
      const line = el('span', 'flex items-center gap-2 min-w-0');
      const swatch = el('span', `size-2 shrink-0 rounded-full ${entity.own ? 'bg-chart-1' : entity.swatch}`);
      swatch.setAttribute('aria-hidden', 'true');
      line.append(swatch, el('span', `truncate${entity.own ? ' type-body-strong text-foreground' : ''}`, entity.name));
      name.append(line);
      return simpleRow([name, ...ENGINES.map((engine, i) => countCell(entity.counts(engine.code), i === ENGINES.length - 1 ? 'pr-4' : ''))]);
    }),
  );

  const rows = relatedKeywordsOf(prompt).map(keywordRow);
  if (!prompt.linked) rows.unshift(linkKeywordRow());
  $('[data-prompt-keywords]', inspector).replaceChildren(...rows);
}

inspector.addEventListener('click', (event) => {
  if (event.target.closest('[data-prompt-entity-metric] [role="radio"]') && openPromptId) fillCompetitors(PROMPT_BY_ID.get(openPromptId));
});

/** ConfidenceIndicator (23 section 8.2): a 48 x 12 px interval bar on the shared scale 0% to 100%, with its text. */
function confidenceIndicator(counts) {
  const interval = wilsonInterval(counts.k, counts.n);
  const wrap = el('span', 'flex items-center gap-2');
  const bar = el('span', 'relative w-12 h-3 shrink-0');
  bar.setAttribute('aria-hidden', 'true');
  const axis = el('span', 'absolute inset-x-0 top-1/2 h-px bg-border-strong');
  const segment = el('span', 'absolute top-1/2 h-0.5 -translate-y-1/2 bg-foreground-secondary');
  segment.style.left = `${interval.low * 100}%`;
  segment.style.width = `${(interval.high - interval.low) * 100}%`;
  const point = el('span', 'absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground');
  point.style.left = `${(counts.k / counts.n) * 100}%`;
  bar.append(axis, segment, point);
  const text = el('span', 'type-meta num whitespace-nowrap', formatInterval(interval.low, interval.high));
  wrap.append(bar, text);
  wrap.setAttribute('aria-label', `95% interval ${formatInterval(interval.low, interval.high)}`);
  wrap.setAttribute('role', 'img');
  return wrap;
}

function fillStats(prompt) {
  for (const metric of ['mention', 'citation']) {
    $(`[data-prompt-stats-${metric}]`, inspector).replaceChildren(
      ...ENGINES.map((engine) => {
        const counts = countsOf(prompt, engine.code, metric);
        const name = el('td', 'pl-4');
        const line = el('span', 'flex items-center gap-2 min-w-0');
        line.append(engineLogo(engine.name), el('span', 'truncate', engine.label));
        name.append(line);
        const status = rateState(counts.n);
        if (status !== 'ok') {
          const gap = el('td', 'pr-4 pl-3');
          gap.colSpan = 3;
          gap.append(status === 'none' ? el('span', 'type-meta', absenceSentence(prompt, engine.code)) : insufficient(`Not enough data: ${plural(counts.n, 'answer')}`));
          return simpleRow([name, gap]);
        }
        const interval = el('td', 'pl-3');
        interval.append(confidenceIndicator(counts));
        return simpleRow([name, el('td', 'num', percent0(counts.k / counts.n)), interval, el('td', 'pr-4 type-label num whitespace-nowrap', `${formatSampleCount(counts.k, counts.n)} answers`)]);
      }),
    );
  }
}

// History chart: the 28-day rolling mention rate at each weekly run, with its Wilson interval (17 section 7.3)
const historyEngine = $('#prompt-history-engine');
const historyEl = $('#chart-prompt-history');
let historyChart = null;

function renderHistoryChart() {
  if (!openPromptId) return;
  const prompt = PROMPT_BY_ID.get(openPromptId);
  const engine = engineOf(historyEngine.dataset.value);
  const counts = prompt.engines[engine.code];
  const note = $('[data-prompt-history-note]', inspector);
  const usable = rateState(counts.n) === 'ok';
  historyEl.hidden = !usable;
  if (!usable) {
    note.textContent = counts.n === 0 ? `${engine.label}: ${absenceOf(prompt, engine.code).reason}.` : `${plural(counts.n, 'answer')} on ${engine.label}: too few for a trend.`;
    return;
  }
  note.textContent = `28-day rolling rate at each weekly ${engine.asked ? 'run' : 'rank check'}, with its 95% interval. ${plural(counts.n, 'answer')} per point.`;
  if (historyEl.clientWidth === 0) return;
  historyChart ??= echarts.init(historyEl, null, { renderer: 'canvas' });
  const series = rollingCounts(prompt, engine.code);
  const intervals = series.map((point) => wilsonInterval(point.k, point.n));
  const axes = charts.axisTheme();
  const color = charts.token('chart-1');
  const value = (ratio) => Math.round(ratio * 1000) / 10;
  historyEl.setAttribute('aria-label', `Mention rate on ${engine.label} over 8 weeks, now ${percent0(counts.mention / counts.n)}`);
  historyChart.setOption(
    {
      animation: false,
      grid: { ...charts.GRID, right: prompt.versionChanged ? 28 : 16 },
      xAxis: { type: 'category', data: WEEKS, boundaryGap: false, ...axes.x, axisLabel: { ...axes.x.axisLabel, interval: 1 } },
      yAxis: { type: 'value', min: 0, max: 100, interval: 50, ...axes.y, axisLabel: { ...axes.y.axisLabel, formatter: (v) => `${v}%` } },
      tooltip: charts.tooltipTheme((rows) =>
        rows
          .filter((row) => row.seriesId === 'value')
          .flatMap((row) => {
            const point = series[row.dataIndex];
            const interval = intervals[row.dataIndex];
            return [
              { color: row.color, name: 'Mention rate', value: `${percent0(point.k / point.n)} (${formatSampleCount(point.k, point.n)})` },
              { color: charts.token('chart-reference'), name: '95% interval', value: formatInterval(interval.low, interval.high) },
            ];
          }),
      ),
      series: [
        { id: 'ci-low', type: 'line', stack: 'ci', data: intervals.map((interval) => value(interval.low)), lineStyle: { opacity: 0 }, symbol: 'none', silent: true, tooltip: { show: false } },
        { id: 'ci-band', type: 'line', stack: 'ci', data: intervals.map((interval) => value(interval.high - interval.low)), lineStyle: { opacity: 0 }, areaStyle: { color: charts.token('chart-1', 0.14) }, symbol: 'none', silent: true, tooltip: { show: false } },
        {
          id: 'value',
          type: 'line',
          data: series.map((point) => value(point.k / point.n)),
          color,
          lineStyle: { width: 2, join: 'round' },
          symbol: 'circle',
          symbolSize: 6,
          showSymbol: false,
          emphasis: { disabled: true },
          // A version boundary: the rates before and after it are not compared (17 section 9)
          markLine: prompt.versionChanged
            ? {
                silent: true,
                symbol: 'none',
                lineStyle: { color: charts.token('chart-axis'), type: 'dashed', width: 1 },
                label: { color: charts.token('chart-label'), fontFamily: charts.fontFamily(), fontSize: 12, formatter: `v${prompt.version}`, position: 'end', distance: 4 },
                data: [{ xAxis: prompt.versionDay }],
              }
            : undefined,
        },
      ],
    },
    true,
  );
  historyChart.resize();
}
historyEngine.addEventListener('change', renderHistoryChart);
inspector.addEventListener('inspector-tab', (event) => {
  if (event.detail.tab === 'history') window.requestAnimationFrame(renderHistoryChart);
});
if (window.ResizeObserver) new window.ResizeObserver(() => historyChart?.resize()).observe(historyEl);
new window.MutationObserver(() => !inspector.hidden && renderHistoryChart()).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

// The History tab opens the day-by-day comparison for the platform the trend chart is showing
const openCompare = initCompareDays();
const compareButton = el('button', 'self-start h-control-sm px-2 rounded-md border border-border bg-surface flex items-center gap-1.5 whitespace-nowrap type-body-strong text-foreground hover:bg-surface-hover', 'Compare days');
compareButton.type = 'button';
compareButton.prepend(icon('columns-3', 'size-icon shrink-0'));
$('section[data-panel="history"]', inspector).prepend(compareButton);
compareButton.addEventListener('click', () => openCompare(openPromptId, historyEngine.dataset.value, compareButton));

/** What the team wrote about the prompt: the Notes tab of the page drawer, with the count in its label. */
function fillNotes(prompt) {
  const subject = promptNotesSubject(prompt.id, prompt.text);
  const blocks = notesTab(subject, {
    redraw: (key) => {
      fillNotes(prompt);
      $('[data-panel="prompt-notes"]', inspector).querySelector(`[data-restore="${key}"]`)?.focus();
    },
    openPage: openSitePage,
    goToCheck: () => {},
  });
  $('[data-panel="prompt-notes"]', inspector).replaceChildren(...blocks);
  const count = noteCount(subject);
  $('[data-tab="prompt-notes"]', inspector).replaceChildren('Notes', ...(count > 0 ? noteBadge(count, plural) : []));
}

function fillPrompt(id) {
  const prompt = PROMPT_BY_ID.get(id);
  openPromptId = id;
  $('#inspector-title').textContent = prompt.text;
  const topic = el('button', `${NEUTRAL_BADGE} hover:bg-surface-hover disabled:hover:bg-neutral-subtle`, prompt.topic);
  topic.type = 'button';
  topic.dataset.promptTopic = prompt.topic;
  topic.disabled = !explorer.hasTopic(prompt.topic);
  if (!topic.disabled) topic.dataset.tip = 'Open the group';
  $('[data-inspector-badges]', inspector).replaceChildren(topic, ui.badge(TYPE_LABEL[prompt.type]), ui.badge(`v${prompt.version}`), ui.badge('India'), ...(prompt.branded ? [ui.badge('Branded')] : []));
  inspectorContext(prompt);
  fillStrip(prompt);
  $('[data-prompt-latest]', inspector).replaceChildren(...ENGINES.map((engine) => responsePreview(prompt, engine)));
  fillHistory(prompt);
  fillCitations(prompt);
  fillCompetitors(prompt);
  fillStats(prompt);
  fillNotes(prompt);
  // The engine with the most observations is the one worth a trend
  const busiest = [...ENGINES].sort((a, b) => prompt.engines[b.code].n - prompt.engines[a.code].n)[0];
  setSelectValue(historyEngine, busiest.code);
  window.requestAnimationFrame(renderHistoryChart);
}

/** After the list changed under an open inspector: its position line and the active row follow. */
export function refreshPromptInspector() {
  const open = ui.inspectorState();
  if (!open.open || open.type !== 'prompt') return;
  inspectorContext(PROMPT_BY_ID.get(open.id));
  ui.syncActiveRow();
}

/**
 * The header as the app draws it for a prompt: Open page, More and Close on the title row, the chips with Run now at
 * the end of their row, and the strip of rates above the tabs. The shell is shared, so this only moves the prompt's
 * own parts; the shell still shows and hides them with the type of the drawer.
 */
function arrangeHeader() {
  const run = $('[data-prompt-run]', inspector);
  const badges = $('[data-inspector-badges]', inspector);
  const row = el('div', 'mt-2 flex items-center gap-2');
  badges.before(row);
  badges.classList.replace('mt-2', 'min-w-0');
  badges.classList.add('flex-1');
  run.classList.replace('gap-1.5', 'gap-2');
  row.append(badges, run);
  const more = $('[data-popup="menu-prompt-row"]', inspector);
  const openPage = el('button', more.className);
  openPage.type = 'button';
  openPage.hidden = true;
  openPage.dataset.inspectorType = 'prompt';
  openPage.dataset.tip = 'Open page';
  openPage.dataset.previewNote = 'The prompt on a page of its own';
  openPage.setAttribute('aria-label', 'Open page');
  openPage.append(icon('maximize-2', 'size-icon-sm'));
  more.before(openPage);
  const strip = $('[data-prompt-kv]', inspector);
  // A full-width line above it, as the strip's border in the app, and the rates in one bordered group
  strip.className = "relative mt-3 mb-3 grid overflow-hidden rounded-lg border border-border-subtle bg-surface before:pointer-events-none before:absolute before:-top-3 before:-right-4 before:-left-4 before:h-px before:bg-border before:content-['']";
  strip.hidden = true;
  $('[role="tablist"][data-inspector-type="prompt"]', inspector).before(strip);
}

/**
 * Registers the prompt type with the inspector shell. `host` is the Explorer's side of the contract:
 * positionOf(prompt) for the "3 of 250" line, order() for stepping with J and K, canOpen(id),
 * hasTopic(name) and openTopic(name) for the topic badge.
 */
export function initPromptInspector(host) {
  explorer = host;
  arrangeHeader();
  ui.registerInspectorType('prompt', {
    noun: 'prompt',
    back: 'Prompts',
    width: 640,
    defaultTab: 'latest',
    has: (id) => PROMPT_BY_ID.has(id) && host.canOpen(id),
    fill: fillPrompt,
    order: host.order,
  });
  window.addEventListener('inspector-close', () => {
    openPromptId = null;
  });
  inspector.addEventListener('click', (event) => {
    const topic = event.target.closest('[data-prompt-topic]');
    if (topic) host.openTopic(topic.dataset.promptTopic);
  });
}
