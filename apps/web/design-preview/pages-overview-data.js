/**
 * The numbers of Pages > Overview: what the crawl in view says the site is made of. Pure: `overviewData(site)` takes the
 * crawl as plain data, so `node design-preview/pages-overview-data.check.mjs` can test it on a small site.
 *
 * `site` is `{ pages, depth, tierOf(page), issuesOf(id) }`: the pages of the crawl in view, the click depth by page id
 * (missing when no link path reaches the page), the tier id of a page (null when it has none) and the issues of a page
 * as `{ error, warning, notice, total }`.
 *
 * A "live" page is one that answers 200. Everything about indexing, sections, depth and tiers counts live pages only: an
 * address that redirects or fails is a status, not a page of the site. Issues are the exception: they count every
 * address, because an error page is itself a finding, and the totals then match the Issues page.
 */

export const DEPTH_MAX = 6;
export const SECTION_LIMIT = 8;

const isLive = (page) => page.status === 200;

/** The section of the site a page is in: its first folder, or "/" for a page at the top level. */
export function sectionOf(page) {
  const parts = page.path.split('/').filter(Boolean);
  return parts.length > 1 ? `/${parts[0]}/` : '/';
}

/** The status of every address, in four groups; the keys are also the filters of the pages table. */
function statusGroups(pages) {
  const count = (test) => pages.filter(test).length;
  const groups = [
    { key: 'live', label: 'Live pages', detail: 'Return 200', count: count(isLive) },
    { key: 'redirect', label: 'Redirects', detail: 'Return 3xx', count: count((page) => page.status >= 300 && page.status < 400) },
    { key: 'client', label: 'Client errors', detail: 'Return 4xx', count: count((page) => page.status >= 400 && page.status < 500) },
    { key: 'server', label: 'Server errors', detail: 'Return 5xx', count: count((page) => page.status >= 500) },
  ];
  // An address that gave no status (a timeout) still counts as an address, so the groups always add up to all of them
  const answered = groups.reduce((sum, group) => sum + group.count, 0);
  return answered < pages.length ? [...groups, { key: 'other', label: 'No answer', detail: 'No status', count: pages.length - answered }] : groups;
}

export function overviewData(site) {
  const { pages, depth, tierOf, issuesOf } = site;
  const live = pages.filter(isLive);
  const indexable = live.filter((page) => page.indexable);
  const inSitemapIndexable = indexable.filter((page) => page.inSitemap);
  const reachable = live.filter((page) => depth[page.id] !== undefined);

  // Sections: the biggest folders, each split into pages with an issue and pages without
  const bySection = new Map();
  live.forEach((page) => {
    const key = sectionOf(page);
    const entry = bySection.get(key) ?? { section: key, live: 0, withIssues: 0 };
    entry.live += 1;
    if (issuesOf(page.id).total > 0) entry.withIssues += 1;
    bySection.set(key, entry);
  });
  const sections = [...bySection.values()].sort((a, b) => b.live - a.live || a.section.localeCompare(b.section));

  // Depth: clicks from the home page, 0 to DEPTH_MAX and over, then the pages no link path reaches
  const depthColumns = Array.from({ length: DEPTH_MAX + 1 }, (_, clicks) => ({ key: String(clicks), label: clicks === DEPTH_MAX ? `${DEPTH_MAX}+` : String(clicks), count: 0 }));
  reachable.forEach((page) => (depthColumns[Math.min(depth[page.id], DEPTH_MAX)].count += 1));
  const unreachable = live.length - reachable.length;

  // Issues count over every address, as the Issues page does (an error page has its own issue), so the two pages agree
  const withIssue = pages.filter((page) => issuesOf(page.id).total > 0);
  const severity = (name) => pages.filter((page) => issuesOf(page.id)[name] > 0).length;

  return {
    addresses: pages.length,
    live: live.length,
    indexable: indexable.length,
    reachable: reachable.length,
    unreachable,
    withIssue: withIssue.length,
    status: statusGroups(pages),
    funnel: [
      { key: 'addresses', label: 'Addresses crawled', count: pages.length },
      { key: 'live', label: 'Live pages', count: live.length },
      { key: 'indexable', label: 'Indexable', count: indexable.length },
      { key: 'sitemap', label: 'Indexable and in the sitemap', count: inSitemapIndexable.length },
    ],
    sections: { top: sections.slice(0, SECTION_LIMIT), others: sections.slice(SECTION_LIMIT).reduce((sum, entry) => ({ live: sum.live + entry.live, withIssues: sum.withIssues + entry.withIssues, count: sum.count + 1 }), { live: 0, withIssues: 0, count: 0 }) },
    tiers: [...new Set(live.map((page) => tierOf(page)))].map((id) => ({ id, count: live.filter((page) => tierOf(page) === id).length })),
    depth: { columns: depthColumns, unreachable },
    sitemap: {
      // Disjoint: a live indexable page is in the sitemap or not; an address that is not live can only be listed by mistake
      both: live.filter((page) => page.inSitemap && page.indexable).length,
      missing: indexable.filter((page) => !page.inSitemap).length,
      notLive: pages.filter((page) => page.inSitemap && !isLive(page)).length,
      notIndexable: live.filter((page) => page.inSitemap && !page.indexable).length,
    },
    issues: { error: severity('error'), warning: severity('warning'), notice: severity('notice') },
  };
}

/** New and removed pages between the crawl in view (number n) and the one before it; null for the first crawl. */
export function crawlChanges(allPages, n) {
  if (n <= 1) return null;
  return {
    added: allPages.filter((page) => page.since === n).length,
    removed: allPages.filter((page) => page.lastSeen === n - 1).length,
  };
}
