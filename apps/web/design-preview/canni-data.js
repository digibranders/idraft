/**
 * Data of the Cannibalization and Switching page (mock). Eventus Security's tracked keywords (kw-grouped-data.js) get a
 * daily check history of 90 days, made here from a seeded generator, and the detector of docs/08 section 9 reads it:
 * the classes, the switch events and the page pairs on the page all come from that one function, so the strip, the
 * tables and the drawer always agree. The real app reads `seo.domain_rank_observations` (`all_organic_ranks`,
 * `all_urls`), which every depth-100 check already stores, so none of this costs a provider call.
 *
 * A check holds the rank of each own page in the top 100, one page per distinct rank. A page nested under another
 * result (a sitelink-style sub-result) shares that rank and is kept apart as `grouped`: it is not a second result and
 * never counts as co-ranking (docs/09 section 2). A check whose result address Google hid behind a redirect is
 * `readable: false`: it names no page, so it is skipped for switches.
 */
import { store, GROUPS } from './kw-grouped-data.js';

export const OWN_DOMAIN = 'eventussecurity.com';
export const DAYS = 90;
export const PERIODS = [
  { id: 14, label: 'Last 14 days' },
  { id: 30, label: 'Last 30 days' },
  { id: 90, label: 'Last 90 days' },
];
export const DEVICES = [
  { id: 'desktop', label: 'Desktop' },
  { id: 'mobile', label: 'Mobile' },
];
/** The least ranked checks the detector reads before it says anything about a keyword (cannibalization_v1 is told on 30 checks). */
export const MIN_CHECKS = 10;
/** A page that comes back within this many days of leaving is a flip-flop, not a move. */
export const FLIP_DAYS = 14;

export const PAGES = [
  { id: 'best', short: 'Best providers', path: '/best-soc-as-a-service-providers-2025', title: 'Best SOC as a Service Providers 2025', kind: 'article' },
  { id: 'managed', short: 'Managed SOC', path: '/managed-soc-service', title: 'Managed SOC Service | Eventus Security', kind: 'service' },
  { id: 'soc', short: 'SOC as a service', path: '/solutions/security-operations-center', title: 'Security Operations Center as a Service', kind: 'service' },
  { id: 'whatis', short: 'What is SOC', path: '/blog/what-is-soc-as-a-service', title: 'What Is SOC as a Service? A Buyer Guide', kind: 'article' },
  { id: 'pricing', short: 'Pricing', path: '/pricing', title: 'SOC as a Service Pricing and Plans', kind: 'service' },
  { id: 'pricingguide', short: 'Pricing guide', path: '/blog/soc-pricing-explained', title: 'SOC Pricing Explained: What Managed SOC Costs', kind: 'article' },
  { id: 'mssp', short: 'MSSP programs', path: '/solutions/mssp', title: 'MSSP and SOC Partner Programs', kind: 'service' },
  { id: 'vendors', short: 'Vendors compared', path: '/blog/soc-vendors-compared', title: 'SOC Vendors Compared: How to Choose a Provider', kind: 'article' },
  { id: 'monitoring', short: '24/7 monitoring', path: '/services/24x7-soc-monitoring', title: '24/7 SOC Monitoring Service', kind: 'service' },
  { id: 'india', short: 'SOC in India', path: '/in/managed-soc-services-india', title: 'Managed SOC Services in India', kind: 'service' },
  { id: 'indiacos', short: 'India companies', path: '/in/soc-companies-india', title: 'SOC Companies in India | Eventus Security', kind: 'service' },
  { id: 'home', short: 'Home', path: '/', title: 'Eventus Security | Managed SOC and MDR', kind: 'home' },
];
const PAGE_BY_ID = new Map(PAGES.map((page) => [page.id, page]));
export const pageOf = (id) => PAGE_BY_ID.get(id);

const DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const END_MS = Date.UTC(2026, 10, 26);
/** The date of check `d` (0 is the oldest of the 90, 89 is today). */
export const dateOf = (d) => DATE.format(new Date(END_MS - (DAYS - 1 - d) * 86_400_000));

// What each keyword does, by device. [primary page, other page, kind, gap, target]: the kinds are told in `build`.
// 'best soc service provider' and 'top soc service provider' are what a production check found on 2026-11-04.
const SCENARIOS = {
  'best soc service provider': { co: ['best', 'managed', 11, 'best'] },
  'top soc service provider': { co: ['best', 'managed', 4, 'best'] },
  'security operations center as a service': { flip: ['soc', 'monitoring', 6, 'soc'] },
  'managed soc pricing': { flip: ['pricing', 'pricingguide', 8, 'pricing'] },
  'soc as a service pricing': { flip: ['pricing', 'pricingguide', 5, 'pricing'] },
  'best soc as a service': { splitco: ['best', 'vendors', 5, 'best'] },
  'managed soc provider': { splitco: ['managed', 'soc', 7, 'managed'] },
  'soc service providers in india': { flip: ['india', 'indiacos', 7, 'india'] },
  'managed soc services in india': { co: ['india', 'managed', 11, 'india'] },
  'soc companies in india': { co: ['indiacos', 'india', 6, 'indiacos'] },
  'soc service provider': { drift: ['managed', 'soc', 0, 'managed'] },
  'soc as a service companies': { drift: ['best', 'vendors', 1, 'best'] },
  'soc as a service vendors in india': { drift: ['indiacos', 'india', 0, 'indiacos'] },
  'soc vendors': { moved: ['vendors', 'best', -3, 'best'] },
  'ai driven soc': { moved: ['whatis', 'soc', 2, 'soc'] },
  'soc providers': { grouped: ['managed', 'soc', 0, 'managed'] },
  'soc service providers': { flipback: ['managed', 'best', 4, 'managed'] },
  '24/7 soc': { co: ['monitoring', 'soc', 5, 'monitoring'] },
  'managed soc': { co: ['managed', 'soc', 8, 'managed'] },
  'soc-as-a-service': { moved: ['whatis', 'soc', 2, 'soc'] },
  'managed soc as a service solution provider': { moved: ['soc', 'managed', -2, 'managed'] },
};
const DEFAULT_PAGE = { [GROUPS[0].name]: 'best', [GROUPS[1].name]: 'soc', [GROUPS[2].name]: 'india' };

const hash = (text) => [...text].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7) >>> 0;
function rng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (rank) => Math.max(1, Math.min(100, Math.round(rank)));

/**
 * The 90 checks of one keyword on one device. The last check keeps the rank the Keywords page shows, so the two
 * pages never disagree about where a keyword stands today.
 */
function build(keyword, device) {
  const now = keyword.ranks[device];
  const spec = SCENARIOS[keyword.keyword] ?? {};
  const kind = Object.keys(spec)[0] ?? 'stable';
  const [mainId, otherId, gap, targetId] = spec[kind] ?? [DEFAULT_PAGE[keyword.group] ?? 'home', null, 0, DEFAULT_PAGE[keyword.group] ?? 'home'];
  const target = kind === 'stable' && keyword.group === GROUPS[1].name ? null : targetId;
  const random = rng(hash(`${keyword.keyword}|${device}`));
  const checks = [];
  if (typeof now !== 'number') {
    for (let d = 0; d < DAYS; d += 1) checks.push({ d, readable: true, ranks: [], grouped: [], best: null });
    return { checks, target };
  }
  // Stretches: which page is the best one, for how long. The last stretch is always the page that holds `now`.
  const stretches = [];
  const moveAt = 45 + Math.floor(random() * 30);
  if (kind === 'flip' || kind === 'drift' || kind === 'splitco') {
    let d = DAYS;
    let page = mainId;
    while (d > 0) {
      const length = 2 + Math.floor(random() * 4);
      stretches.unshift({ from: Math.max(0, d - length), to: d, page });
      d -= length;
      page = page === mainId ? otherId : mainId;
    }
  } else if (kind === 'moved') stretches.push({ from: 0, to: moveAt, page: otherId }, { from: moveAt, to: DAYS, page: mainId });
  else if (kind === 'flipback') {
    const at = 58 + Math.floor(random() * 8);
    stretches.push({ from: 0, to: at, page: mainId }, { from: at, to: at + 6, page: otherId }, { from: at + 6, to: DAYS, page: mainId });
  } else stretches.push({ from: 0, to: DAYS, page: mainId });

  for (let d = 0; d < DAYS; d += 1) {
    const stretch = stretches.find((entry) => d >= entry.from && d < entry.to);
    const drift = Math.round(Math.sin((d + hash(keyword.keyword) % 9) / 7) * 1.4);
    const wobble = Math.floor(random() * 3) - 1;
    const ownRank = d === DAYS - 1 ? now : clamp(now + drift + wobble);
    // A page that is not the main one ranks lower, by `gap` places (a negative gap: the moved-to page ranks higher)
    const offMain = stretch.page !== mainId && kind !== 'drift' && kind !== 'moved';
    const bestRank = d === DAYS - 1 ? now : clamp(ownRank + (offMain ? Math.abs(gap) : 0));
    const readable = d !== DAYS - 1 && random() > 0.97 ? false : true;
    const ranks = [];
    const grouped = [];
    if (readable) {
      ranks.push({ page: stretch.page, rank: bestRank });
      const second = stretch.page === mainId ? otherId : mainId;
      if (kind === 'co' && random() > 0.08 && !(device === 'mobile' && keyword.keyword === 'top soc service provider')) ranks.push({ page: otherId, rank: clamp(bestRank + gap + Math.floor(random() * 3) - 1) });
      // Both pages are on the page together, and the best one changes: the pair splits the keyword between them
      if (kind === 'splitco') ranks.push({ page: second, rank: clamp(bestRank + 1 + Math.floor(random() * 4)) });
      if (kind === 'grouped') grouped.push(otherId);
    }
    ranks.sort((a, b) => a.rank - b.rank);
    checks.push({ d, readable, ranks, grouped, best: readable ? ranks[0] : null });
  }
  return { checks, target };
}

const cache = new Map();
function seriesOf(keyword, device) {
  const key = `${keyword.id}|${device}`;
  if (!cache.has(key)) cache.set(key, build(keyword, device));
  return cache.get(key);
}

const median = (values) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/**
 * The detector (docs/08 section 9, classes unchanged) over the checks `[from, to)` of one series. A switch counts only
 * when the new page holds the best rank on the next readable check too, so one odd reading is not a switch
 * (`flickers` counts those). A page that returns within FLIP_DAYS makes its return a flip-flop.
 */
export function analyse(series, from, to) {
  const window = series.checks.slice(from, to);
  const readable = window.filter((check) => check.readable);
  const ranked = readable.filter((check) => check.best);
  const events = [];
  let flickers = 0;
  let longestHold = 0;
  if (ranked.length > 0) {
    let current = ranked[0].best.page;
    let since = ranked[0].d;
    for (let i = 1; i < ranked.length; i += 1) {
      const check = ranked[i];
      if (check.best.page === current) continue;
      const next = ranked[i + 1];
      if (!next || next.best.page !== check.best.page) {
        flickers += 1;
        continue;
      }
      const held = check.d - since;
      longestHold = Math.max(longestHold, held);
      // The return is the flip-flop: the page that took over goes back to the one it replaced, within FLIP_DAYS
      const revert = events.some((event) => event.from === check.best.page && event.to === current && check.d - event.d <= FLIP_DAYS);
      events.push({ d: check.d, from: current, to: check.best.page, before: ranked[i - 1].best.rank, after: check.best.rank, held, revert });
      current = check.best.page;
      since = check.d;
    }
    longestHold = Math.max(longestHold, ranked[ranked.length - 1].d - since);
  }

  const pages = new Map();
  const seen = (page) => {
    if (!pages.has(page)) pages.set(page, { page, ranked: 0, best: 0, ranks: [], bestRanks: [], grouped: 0, last: null });
    return pages.get(page);
  };
  ranked.forEach((check) => {
    check.ranks.forEach(({ page, rank }) => {
      const entry = seen(page);
      entry.ranked += 1;
      entry.ranks.push(rank);
      entry.last = { d: check.d, rank };
    });
    seen(check.best.page).best += 1;
    seen(check.best.page).bestRanks.push(check.best.rank);
    check.grouped.forEach((page) => (seen(page).grouped += 1));
  });
  const perPage = [...pages.values()]
    .map((entry) => ({ ...entry, share: entry.ranked / ranked.length, median: median(entry.ranks), bestEver: Math.min(...entry.ranks, 101) }))
    .sort((a, b) => b.best - a.best || b.ranked - a.ranked);
  // The page to compare with is the one that ranks best when it is the ranking page (on at least 3 checks), not the one
  // that ranks most often: a keyword Google hands to the weaker page half the time is the case worth finding
  const primary = [...perPage].filter((entry) => entry.best >= 3).sort((a, b) => median(a.bestRanks) - median(b.bestRanks))[0]?.page ?? perPage[0]?.page ?? null;
  const primaryRanks = ranked.filter((check) => check.best.page === primary).map((check) => check.best.rank);
  const otherRanks = ranked.filter((check) => check.best.page !== primary).map((check) => check.best.rank);
  const penalty = otherRanks.length > 0 && primaryRanks.length > 0 ? Math.max(0, median(otherRanks) - median(primaryRanks)) : 0;
  const pairs = ranked.length === 0 ? 0 : ranked.filter((check) => check.ranks.length >= 2 && check.ranks[1].rank <= 20).length / ranked.length;
  const switchRate = ranked.length > 1 ? events.length / (ranked.length - 1) : 0;
  const rankingPages = new Set(ranked.map((check) => check.best.page));

  let verdict = 'none';
  if (ranked.length === 0) verdict = 'unranked';
  else if (ranked.length < MIN_CHECKS) verdict = 'insufficient';
  else if (rankingPages.size >= 2 && switchRate >= 0.2 && penalty >= 3) verdict = 'likely';
  else if (pairs >= 0.5) verdict = 'co_ranking';
  else if (switchRate >= 0.2) verdict = 'unstable';

  const last = ranked[ranked.length - 1] ?? null;
  return {
    verdict,
    checks: readable.length,
    unreadable: window.length - readable.length,
    rankedChecks: ranked.length,
    pages: perPage,
    primary,
    penalty,
    switchRate,
    coRate: pairs,
    events,
    flickers,
    reverts: events.filter((event) => event.revert).length,
    longestHold,
    current: last ? last.best.page : null,
    currentRank: last ? last.best.rank : null,
    heldNow: last && events.length > 0 ? last.d - events[events.length - 1].d : last ? ranked.length : 0,
    groupedPages: [...new Set(ranked.flatMap((check) => check.grouped))],
    // One entry per check of the window, for the history strip: the best page, or why there is none
    strip: window.map((check) => (!check.readable ? { d: check.d, kind: 'unreadable' } : check.best ? { d: check.d, kind: 'page', page: check.best.page, rank: check.best.rank, co: check.ranks.length > 1 } : { d: check.d, kind: 'none' })),
  };
}

/** One row per tracked keyword on a device, read over the last `days` checks and, when it fits, the same number before. */
export function keywordRows({ device, group, days }) {
  return store.keywords
    .filter((keyword) => !keyword.archived && (group === 'all' || keyword.group === group))
    .map((keyword) => {
      const series = seriesOf(keyword, device);
      const now = analyse(series, DAYS - days, DAYS);
      const before = DAYS - 2 * days >= 0 ? analyse(series, DAYS - 2 * days, DAYS - days) : null;
      const target = series.target;
      return {
        id: `${keyword.id}-${device}`,
        keyword: keyword.keyword,
        group: keyword.group,
        volume: keyword.volume,
        device,
        series,
        now,
        before,
        target,
        // The ranking page is the target page, or there is no target to miss
        onTarget: target === null || now.current === null ? null : now.current === target,
      };
    });
}

/** The pages of a keyword in the order of their colors: the page to compare with first, then by how often they ranked. */
export function colorsOf(now) {
  const order = [...now.pages].sort((a, b) => (a.page === now.primary ? -1 : b.page === now.primary ? 1 : b.ranked - a.ranked));
  return new Map(order.map((entry, index) => [entry.page, index < 6 ? `chart-${index + 1}` : 'chart-other']));
}

/**
 * What names a page across the strip, the chart, the table and the drawer: a letter (A for the page to compare with) and
 * a color. The letter carries the identity, so nothing depends on seeing color (20-accessibility).
 */
export function pageKeys(now) {
  const colors = colorsOf(now);
  return new Map([...colors.entries()].map(([id, token], index) => [id, { token, letter: index < 6 ? 'ABCDEF'[index] : '+' }]));
}

export const isConflict =(row) => row.now.verdict === 'likely' || row.now.verdict === 'co_ranking' || row.now.verdict === 'unstable';

const sum = (values) => values.reduce((total, value) => total + value, 0);

/** The six figures of the Cannibalization strip, each with the figure for the same number of days before. */
export function conflictHeadline(rows) {
  const count = (list, verdict) => list.filter((row) => row.now.verdict === verdict).length;
  const prior = rows.filter((row) => row.before).map((row) => ({ ...row, now: row.before }));
  const likely = rows.filter((row) => row.now.verdict === 'likely');
  const penalties = likely.map((row) => row.now.penalty);
  return {
    ranked: rows.filter((row) => row.now.rankedChecks >= MIN_CHECKS).length,
    conflicts: { value: rows.filter(isConflict).length, before: prior.length ? prior.filter(isConflict).length : null },
    likely: { value: likely.length, before: prior.length ? count(prior, 'likely') : null },
    co: { value: count(rows, 'co_ranking'), before: prior.length ? count(prior, 'co_ranking') : null },
    unstable: { value: count(rows, 'unstable'), before: prior.length ? count(prior, 'unstable') : null },
    volume: { value: sum(likely.map((row) => row.volume)), keywords: likely.length },
    penalty: { value: penalties.length ? median(penalties) : null, keywords: penalties.length },
  };
}

const WORDS = (title) => new Set(title.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((word) => word.length > 2 && !['the', 'and', 'for', 'eventus', 'security'].includes(word)));
/** Share of title words two pages have in common (Jaccard). A hint for the causes list, never a verdict. */
export function titleOverlap(a, b) {
  const [x, y] = [WORDS(pageOf(a).title), WORDS(pageOf(b).title)];
  const both = [...x].filter((word) => y.has(word)).length;
  return both / (x.size + y.size - both || 1);
}

/** The pairs of pages that compete on several keywords: the level at which a conflict is fixed (merge, redirect, differentiate). */
export function pairRows(rows) {
  const pairs = new Map();
  rows.filter(isConflict).forEach((row) => {
    const pages = row.now.pages.filter((entry) => entry.ranked >= 3).slice(0, 3);
    for (let i = 0; i < pages.length; i += 1) {
      for (let j = i + 1; j < pages.length; j += 1) {
        const [a, b] = [pages[i], pages[j]].sort((x, y) => x.page.localeCompare(y.page));
        const key = `${a.page}|${b.page}`;
        const pair = pairs.get(key) ?? { id: key, a: a.page, b: b.page, keywords: [], volume: 0, likely: 0, aLeads: 0, bLeads: 0 };
        pair.keywords.push(row);
        pair.volume += row.volume;
        if (row.now.verdict === 'likely') pair.likely += 1;
        if (a.median <= b.median) pair.aLeads += 1;
        else pair.bLeads += 1;
        pairs.set(key, pair);
      }
    }
  });
  return [...pairs.values()].map((pair) => ({ ...pair, overlap: titleOverlap(pair.a, pair.b) })).sort((x, y) => y.volume - x.volume || x.id.localeCompare(y.id));
}

/** Every confirmed switch of the rows, newest first, with the keyword it belongs to. */
export function switchEvents(rows) {
  return rows
    .flatMap((row) => row.now.events.map((event) => ({ id: `${row.id}:${event.d}`, row, event, change: event.before - event.after, awayFromTarget: row.target !== null && event.to !== row.target && event.from === row.target })))
    .sort((a, b) => b.event.d - a.event.d || a.row.keyword.localeCompare(b.row.keyword));
}

/** The six figures of the Switching strip. */
export function switchHeadline(rows) {
  const now = switchEvents(rows);
  const before = rows.filter((row) => row.before).flatMap((row) => row.before.events);
  return {
    ranked: rows.filter((row) => row.now.rankedChecks >= MIN_CHECKS).length,
    switches: { value: now.length, before: rows.some((row) => row.before) ? before.length : null },
    keywords: new Set(now.map((entry) => entry.row.id)).size,
    // Keywords where a page took over and the old one came back (the number of keywords, not of moves)
    flopKeywords: new Set(now.filter((entry) => entry.event.revert).map((entry) => entry.row.id)).size,
    away: now.filter((entry) => entry.awayFromTarget).length,
    improved: now.filter((entry) => entry.change > 0).length,
    dropped: now.filter((entry) => entry.change < 0).length,
    flickers: sum(rows.map((row) => row.now.flickers)),
  };
}

/** Switches per week of the window, split by what the new page did to the rank: the chart above the Switching table. */
export function weeklySwitches(events, days) {
  const weeks = Math.ceil(days / 7);
  const buckets = Array.from({ length: weeks }, (_, index) => ({ from: DAYS - (weeks - index) * 7, improved: 0, same: 0, dropped: 0 }));
  events.forEach(({ event, change }) => {
    const bucket = buckets[Math.min(weeks - 1, Math.max(0, Math.floor((event.d - (DAYS - weeks * 7)) / 7)))];
    if (change > 0) bucket.improved += 1;
    else if (change < 0) bucket.dropped += 1;
    else bucket.same += 1;
  });
  return buckets.map((bucket) => ({ ...bucket, label: `${dateOf(Math.max(0, bucket.from))}` }));
}

export const VERDICTS = {
  likely: { label: 'Likely cannibalization', short: 'Likely', tone: 'warning', what: 'Two or more of your pages swap the best rank, and the keyword ranks 3 or more places worse when the other page is the one that ranks.' },
  co_ranking: { label: 'Co-ranking', short: 'Co-ranking', tone: 'neutral', what: 'Two of your pages are both in the top 20 on at least half of the checks. Often fine, for example a service page beside a guide.' },
  unstable: { label: 'Unstable page', short: 'Unstable', tone: 'neutral', what: 'The ranking page changes often, but the rank does not get worse for it.' },
  none: { label: 'No conflict', short: 'None', tone: 'neutral', what: 'One page ranks, or the pages do not compete.' },
  unranked: { label: 'Not in the top 100', short: 'Not ranked', tone: 'neutral', what: 'None of your pages ranked in the top 100 in this period, so there is nothing to compete.' },
  insufficient: { label: 'Not enough checks', short: 'Too early', tone: 'neutral', what: `Fewer than ${MIN_CHECKS} checks in this period ranked the keyword, so nothing is said yet.` },
};

let conflictRows = null;

/**
 * How a page of the site takes part in cannibalization: the tracked keywords (desktop, last 30 checks) where it and another
 * page of the site compete, by verdict. A page the keyword checks never see has none. The Monitoring table's column.
 */
export function conflictsOfPath(path) {
  const page = PAGES.find((entry) => entry.path === path);
  const none = { keywords: 0, likely: 0, co: 0, unstable: 0 };
  if (!page) return none;
  conflictRows ??= keywordRows({ device: 'desktop', group: 'all', days: 30 }).filter(isConflict);
  const mine = conflictRows.filter((row) => row.now.pages.some((entry) => entry.page === page.id));
  return {
    keywords: mine.length,
    likely: mine.filter((row) => row.now.verdict === 'likely').length,
    co: mine.filter((row) => row.now.verdict === 'co_ranking').length,
    unstable: mine.filter((row) => row.now.verdict === 'unstable').length,
  };
}
