/* global document, window, MutationObserver, getComputedStyle */
/**
 * The cells and controls of the Keywords table, built as the app builds them (features/rankings/*-cells.tsx,
 * components/app/cells, components/app/sparkline): the same classes, so the same sizes. Plain DOM; the table and the
 * page toolbar of kw-grouped.js put them together.
 */
import { icon } from './perf-ui.js';
import { el, NEUTRAL_BADGE } from './prompts-parts.js';
import { LINK_BUTTON, listRow, markedList, opener, presenceMark } from './prompts-extra-cells.js';
import { BRANDS_NAMES_SHOWN, OWN_NAME, rankedBrands, gained, isRank } from './kw-grouped-model.js';

// -------------------------------------------------------------------------------------------------
// Buttons: the variants of components/ui/button.tsx, and the sizes of the table toolbar

const BASE = 'relative inline-flex shrink-0 items-center justify-center gap-2 rounded-md border type-body-strong whitespace-nowrap transition-colors duration-(--duration-fast) ease-standard select-none focus-visible:focus-ring';
export const GHOST = `${BASE} border-transparent bg-transparent text-foreground-secondary hover:bg-surface-hover hover:text-foreground active:bg-surface-selected active:text-foreground aria-expanded:bg-surface-selected aria-expanded:text-foreground`;
export const SECONDARY = `${BASE} border-border bg-surface text-foreground hover:bg-surface-hover active:bg-surface-selected aria-expanded:bg-surface-selected`;
export const PRIMARY = `${BASE} border-transparent bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-hover`;
export const LINK = `${BASE} border-transparent bg-transparent text-link underline-offset-2 hover:underline h-auto px-0`;
export const DANGER = `${BASE} border-negative-border bg-surface text-negative-text hover:bg-negative-subtle active:bg-negative-subtle`;
export const ICON_SM = 'size-control-sm px-0';
export const SIZE_SM = 'h-control-sm px-2';

/** A button: `kind` is one of the variants above, `size` the size classes. */
export function button(kind, size, children, label) {
  const node = el('button', `${kind} ${size}`);
  node.type = 'button';
  if (label) node.setAttribute('aria-label', label);
  node.append(...children);
  return node;
}

export const iconButton = (iconName, label, kind = GHOST) => {
  const node = button(kind, ICON_SM, [icon(iconName, 'shrink-0 size-icon-sm')], label);
  node.dataset.tip = label;
  return node;
};

/** The segmented control of components/ui/segmented-control.tsx: joined radio labels, the chosen one in the primary tint. */
export function segmented(options, value, label, onPick, labels = false) {
  const group = el('div', 'flex w-fit');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', label);
  options.forEach(([id, text, iconName], index) => {
    const checked = id === value;
    const edge = `${index === 0 ? 'rounded-l-md' : '-ml-px'} ${index === options.length - 1 ? 'rounded-r-md' : ''}`;
    const node = el('button', `inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 border select-none transition-colors duration-(--duration-fast) ease-standard focus-visible:relative focus-visible:focus-ring-inset h-control-sm px-2 ${edge} ${checked ? 'relative border-primary-border bg-primary-subtle type-body-strong text-primary-text' : 'border-border bg-surface type-body text-foreground-secondary hover:bg-surface-hover hover:text-foreground'}`);
    node.type = 'button';
    node.setAttribute('role', 'radio');
    node.setAttribute('aria-checked', String(checked));
    node.setAttribute('aria-label', text);
    node.append(icon(iconName, 'shrink-0 size-icon-sm'));
    if (labels) {
      // The text is laid twice, once in the heavy weight and hidden, so the control does not change width when it is chosen
      const words = el('span', 'grid');
      words.append(el('span', 'col-start-1 row-start-1', text), el('span', 'invisible col-start-1 row-start-1 type-body-strong', text));
      node.append(words);
    } else node.dataset.tip = text;
    node.addEventListener('click', () => onPick(id));
    group.append(node);
  });
  return group;
}

// -------------------------------------------------------------------------------------------------
// Checkbox: components/ui/checkbox.tsx, a 16 px box in a 24 px target

export function checkbox(label, checked, indeterminate = false) {
  const wrap = el('label', 'relative flex size-6 shrink-0 items-center justify-center');
  const box = el('input', 'peer size-4 shrink-0 cursor-pointer appearance-none rounded-sm border border-border-strong bg-surface transition-colors duration-(--duration-fast) ease-standard hover:bg-surface-hover checked:border-primary checked:bg-primary checked:hover:bg-primary-hover indeterminate:border-primary indeterminate:bg-primary indeterminate:hover:bg-primary-hover focus-visible:focus-ring');
  box.type = 'checkbox';
  box.checked = checked;
  box.indeterminate = indeterminate;
  box.setAttribute('aria-label', label);
  const tick = icon('check', 'pointer-events-none absolute size-3 text-primary-foreground hidden peer-checked:block peer-indeterminate:hidden');
  const dash = icon('minus', 'pointer-events-none absolute size-3 text-primary-foreground hidden peer-indeterminate:block');
  wrap.append(box, tick, dash);
  return { wrap, box };
}

// -------------------------------------------------------------------------------------------------
// Sparkline: the canvas of components/app/sparkline/sparkline-cell.tsx, 64 x 20, 1.5 px line, a dot on the last point

const PAD = 2.5;
const TONES = { reference: '--chart-reference', own: '--chart-1', positive: '--positive-solid', negative: '--negative-solid' };

function geometry(values, width, height) {
  const known = values.filter((value) => value !== null);
  const low = Math.min(...known);
  const range = Math.max(...known) - low;
  const step = values.length > 1 ? (width - PAD * 2) / (values.length - 1) : 0;
  const segments = [];
  let run = null;
  values.forEach((value, index) => {
    if (value === null) {
      run = null;
      return;
    }
    const share = range === 0 ? 0.5 : (value - low) / range;
    const at = { x: values.length > 1 ? PAD + index * step : width / 2, y: PAD + (1 - share) * (height - PAD * 2) };
    if (run === null) {
      run = [at];
      segments.push(run);
    } else run.push(at);
  });
  const last = values.at(-1) === null ? null : (segments.at(-1)?.at(-1) ?? null);
  return { segments, last };
}

function draw(canvas) {
  const { values, tone } = canvas.kwSpark;
  const ratio = window.devicePixelRatio || 1;
  const context = canvas.getContext('2d');
  const color = getComputedStyle(document.documentElement).getPropertyValue(TONES[tone]).trim() || '#888';
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = 1.5;
  context.lineJoin = 'round';
  context.lineCap = 'round';
  const { segments, last } = geometry(values, 64, 20);
  segments.forEach((segment) => {
    if (segment.length === 1) {
      context.beginPath();
      context.arc(segment[0].x, segment[0].y, 1.5, 0, Math.PI * 2);
      context.fill();
      return;
    }
    context.beginPath();
    context.moveTo(segment[0].x, segment[0].y);
    segment.slice(1).forEach((point) => context.lineTo(point.x, point.y));
    context.stroke();
  });
  if (last) {
    context.beginPath();
    context.arc(last.x, last.y, 1.5, 0, Math.PI * 2);
    context.fill();
  }
}

// The line takes the theme's colour, so it is drawn again when the theme changes
new MutationObserver(() => document.querySelectorAll('canvas[data-kw-spark]').forEach(draw)).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });

/** The graph of a series, oldest first: a dashed line when there is nothing to draw. `tone` is reference, own, positive or negative. */
export function sparkline(values, label, tone = 'reference') {
  if (values.every((value) => value === null)) {
    const empty = el('span', 'inline-flex items-center justify-center');
    empty.style.width = '64px';
    empty.style.height = '20px';
    empty.setAttribute('role', 'img');
    empty.setAttribute('aria-label', label);
    empty.append(el('span', 'w-full border-b border-dashed border-border'));
    return empty;
  }
  const ratio = window.devicePixelRatio || 1;
  const canvas = document.createElement('canvas');
  canvas.className = 'block shrink-0';
  canvas.width = 64 * ratio;
  canvas.height = 20 * ratio;
  canvas.style.width = '64px';
  canvas.style.height = '20px';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', label);
  canvas.dataset.kwSpark = '';
  canvas.kwSpark = { values, tone };
  draw(canvas);
  return canvas;
}

// -------------------------------------------------------------------------------------------------
// Search Console clicks and impressions: the count and the graph of its 4-day buckets (gsc-trend.ts, gsc-trend-cell.tsx)

const sum = (list) => list.reduce((total, value) => total + value, 0);
const number = (value) => value.toLocaleString('en-US');

/** The movement of a series in words, the colour of its line and the tooltip: the first 12 days against the last 12. */
export function trendWords(buckets, metric) {
  const name = metric === 'clicks' ? 'Clicks' : 'Impressions';
  const earlier = sum(buckets.slice(0, 3));
  const later = sum(buckets.slice(-3));
  const minimum = metric === 'clicks' ? 5 : 20;
  let tone = 'reference';
  let label = `Too few ${name.toLowerCase()} in the last 28 days to show a trend`;
  if (earlier + later >= minimum) {
    const change = earlier === 0 ? Infinity : (later - earlier) / earlier;
    const percent = Math.round(Math.abs(change) * 100);
    if (change >= 0.2) {
      tone = 'positive';
      label = earlier === 0 ? `${name} up from none over the last 28 days` : `${name} up ${percent} percent over the last 28 days`;
    } else if (change <= -0.2) {
      tone = 'negative';
      label = `${name} down ${percent} percent over the last 28 days`;
    } else label = `${name} flat over the last 28 days`;
  }
  return { label, tone, tip: `${label}. First 12 days: ${number(earlier)}. Last 12 days: ${number(later)}` };
}

export function gscCell(value, buckets, metric) {
  const words = trendWords(buckets, metric);
  const cell = el('span', 'flex min-w-0 items-center justify-between gap-2');
  cell.append(el('span', 'truncate num', number(value)), sparkline(buckets, words.label, words.tone));
  cell.dataset.tip = words.tip;
  return cell;
}

// -------------------------------------------------------------------------------------------------
// Rank, Google AI Overview and the Brands list

const RANK_BOX = 'inline-flex w-7 shrink-0 items-center justify-end text-right';

/** A rank on one device with the places it moved since the last check, as rank-cells.tsx shows them. */
export function rankCell(keyword, device) {
  const rank = keyword.ranks[device];
  const before = keyword.before[device];
  const line = el('span', 'flex items-center gap-1.5');
  const box = el('span', RANK_BOX);
  box.append(el('span', `num ${isRank(rank) ? 'text-foreground' : 'text-foreground-tertiary'}`, isRank(rank) ? String(rank) : '-'));
  const change = el('span', 'inline-flex shrink-0 items-center gap-1 text-left num whitespace-nowrap');
  if (isRank(rank) && isRank(before)) {
    const move = gained(keyword, device);
    change.append(el('span', `num ${move > 0 ? 'text-positive-text' : move < 0 ? 'text-negative-text' : 'text-foreground'}`, move > 0 ? `↑${move}` : move < 0 ? `↓${-move}` : '0'));
  } else if (isRank(rank) && before === 'b') change.append(el('span', 'text-positive-text', 'New'));
  else if (isRank(before) && rank === 'b') change.append(el('span', 'text-negative-text', 'Lost'));
  line.append(box, change);
  return line;
}

export function aioCell(info) {
  if (info.aio.kind === 'cited') return el('span', 'inline-flex shrink-0 items-center gap-1 type-micro whitespace-nowrap h-badge rounded-sm border border-transparent px-2 bg-positive-subtle text-positive-text', `#${info.aio.position}`);
  if (info.aio.kind === 'present') return icon('check', 'shrink-0 size-icon text-primary-text');
  return el('span', 'text-foreground-tertiary', info.aio.kind === 'pending' ? 'Pending' : 'No AIO');
}

export function featuresCell(info) {
  if (info.features.length === 0) return el('span', 'text-foreground-tertiary', 'Pending');
  const row = el('span', 'inline-flex items-center gap-1.5');
  info.features.forEach((name) => row.append(icon(name, 'shrink-0 size-icon text-foreground-muted')));
  return row;
}

/** The Brands cell, in the shape of the Prompts column: a mark for the own site, three names with "+N", the list of every brand. */
export function brandsCell(keyword) {
  const brands = rankedBrands(keyword);
  const rivals = brands.filter((brand) => !brand.own);
  if (rivals.length === 0) return el('span', 'text-foreground-tertiary', '-');
  const trigger = el('button', LINK_BUTTON);
  trigger.type = 'button';
  trigger.setAttribute('aria-label', `Brands ranking for ${keyword.keyword}: ${brands.length} ${brands.length === 1 ? 'brand' : 'brands'}. Open the list`);
  trigger.append(el('span', 'truncate', rivals.slice(0, BRANDS_NAMES_SHOWN).map((brand) => brand.name).join(', ')));
  if (rivals.length > BRANDS_NAMES_SHOWN) trigger.append(el('span', 'shrink-0 type-label text-foreground-tertiary', `+${rivals.length - BRANDS_NAMES_SHOWN}`));
  opener(trigger, () => ({
    title: 'Brands ranking for this keyword',
    subtitle: `${keyword.keyword} · Best rank first`,
    rows: brands.map((brand, index) => {
      const main = el('span', 'flex min-w-0 items-center gap-2');
      main.append(el('span', `size-2 shrink-0 rounded-xs bg-chart-${brand.color}`), el('span', 'truncate type-body text-foreground', brand.name));
      if (brand.own) main.append(el('span', `${NEUTRAL_BADGE} shrink-0`, 'You'));
      return listRow({ place: index + 1, main, value: el('span', 'num type-body text-foreground', String(brand.rank)), own: brand.own });
    }),
    note: 'The brands that rank in the results for this keyword on this device. A green check means your site ranks too.',
  }));
  const ranked = brands.some((brand) => brand.own);
  return markedList(presenceMark(ranked, 'Your site ranks for this keyword', 'Your site does not rank for this keyword'), trigger);
}

export { OWN_NAME };
