/* global console */
/**
 * Self-check of the numbers of Pages > Overview (pages-overview-data.js): run `node design-preview/pages-overview-data.check.mjs`
 * from apps/web. It checks that the groups add up on a small site with one known case of each kind, and that the
 * sections beyond the limit are folded into one row.
 */
import assert from 'node:assert/strict';
import { DEPTH_MAX, SECTION_LIMIT, crawlChanges, overviewData, sectionOf } from './pages-overview-data.js';

const page = (id, path, extra = {}) => ({ id, path, status: 200, indexable: true, inSitemap: true, ...extra });
const none = { error: 0, warning: 0, notice: 0, total: 0 };
const pages = [
  page('home', '/'),
  page('a', '/services'),
  page('b', '/blog/one'),
  page('c', '/blog/two', { indexable: false, inSitemap: false }),
  page('d', '/blog/three', { inSitemap: false }),
  page('e', '/blog/four'),
  page('gone', '/gone', { status: 404, inSitemap: true }),
  page('hop', '/old', { status: 301, inSitemap: false }),
  page('boom', '/boom', { status: 503, inSitemap: false }),
  page('deep', '/a/b/c/d/e/f/g/h'),
  page('listed', '/blog/five', { indexable: false, inSitemap: true }),
  page('silent', '/timeout', { status: 0, inSitemap: false }),
];
const depth = { home: 0, a: 1, b: 1, c: 2, d: 3, deep: 9 };
const issues = { b: { error: 1, warning: 0, notice: 0, total: 1 }, d: { error: 0, warning: 2, notice: 1, total: 3 }, gone: { error: 1, warning: 0, notice: 0, total: 1 } };
const site = { pages, depth, tierOf: (entry) => (entry.id === 'a' ? 'tier-1' : null), issuesOf: (id) => issues[id] ?? none };
const data = overviewData(site);

// Status: every address is in exactly one group, even one that gave no answer
assert.equal(data.addresses, 12);
assert.equal(data.live, 8);
assert.deepEqual(data.status.map((group) => [group.key, group.count]), [['live', 8], ['redirect', 1], ['client', 1], ['server', 1], ['other', 1]]);
assert.equal(data.status.reduce((sum, group) => sum + group.count, 0), data.addresses, 'the status groups add up to every address');
assert.deepEqual(overviewData({ ...site, pages: pages.slice(0, 7) }).status.map((group) => group.key), ['live', 'redirect', 'client', 'server'], 'the no-answer group appears only when needed');

// Funnel: each step is a subset of the one above
assert.equal(data.indexable, 6);
assert.deepEqual(data.funnel.map((step) => step.count), [12, 8, 6, 5]);
data.funnel.slice(1).forEach((step, index) => assert.ok(step.count <= data.funnel[index].count, `${step.key} is not above the step before`));

// Depth
assert.equal(data.reachable, 6, 'a page with a depth is reachable');
assert.equal(data.unreachable, 2);
assert.equal(data.reachable + data.unreachable, data.live);
assert.equal(data.depth.columns.length, DEPTH_MAX + 1);
assert.equal(data.depth.columns.reduce((sum, column) => sum + column.count, 0), data.reachable);
assert.equal(data.depth.columns[DEPTH_MAX].count, 1, 'depth 9 lands in the last column');
assert.equal(data.depth.columns[DEPTH_MAX].label, '6+');

// Sections
assert.equal(sectionOf(page('x', '/')), '/');
assert.equal(sectionOf(page('x', '/services')), '/', 'a page at the top level is in "/"');
assert.equal(sectionOf(page('x', '/blog/one')), '/blog/');
assert.deepEqual(data.sections.top.map((entry) => [entry.section, entry.live, entry.withIssues]), [['/blog/', 5, 2], ['/', 2, 0], ['/a/', 1, 0]]);
assert.equal(data.sections.top.reduce((sum, entry) => sum + entry.live, 0) + data.sections.others.live, data.live, 'sections hold every live page');
assert.equal(data.sections.others.count, 0);

// More sections than the limit: the rest are folded into one row that keeps the total
const many = Array.from({ length: SECTION_LIMIT + 3 }, (_, index) => page(`m${index}`, `/s${index}/page`));
const folded = overviewData({ pages: many, depth: {}, tierOf: () => null, issuesOf: (id) => (id === 'm9' ? { ...none, warning: 1, total: 1 } : none) });
// Sections are sorted by size, then by name: "/s7/", "/s8/" and "/s9/" are the three left over
assert.equal(folded.sections.top.length, SECTION_LIMIT);
assert.deepEqual(folded.sections.others, { live: 3, withIssues: 1, count: 3 });
assert.equal(folded.sections.top.reduce((sum, entry) => sum + entry.live, 0) + folded.sections.others.live, folded.live);

// Tiers
assert.deepEqual(data.tiers.sort((a, b) => b.count - a.count).map((tier) => [tier.id, tier.count]), [[null, 7], ['tier-1', 1]]);
assert.equal(data.tiers.reduce((sum, tier) => sum + tier.count, 0), data.live);

// Sitemap: the groups are disjoint and hold every address the sitemap lists
assert.deepEqual(data.sitemap, { both: 5, missing: 1, notLive: 1, notIndexable: 1 });
assert.equal(data.sitemap.both + data.sitemap.missing, data.indexable, 'an indexable page is in the sitemap or missing from it');
assert.equal(data.sitemap.both + data.sitemap.notIndexable + data.sitemap.notLive, pages.filter((entry) => entry.inSitemap).length, 'every address of the sitemap is in one group');

// Issues count every address, once each
assert.equal(data.withIssue, 3, 'a page with several issues counts once, and an error page counts');
assert.deepEqual(data.issues, { error: 2, warning: 1, notice: 1 });

// Changes: none for the first crawl; new and removed between two crawls
assert.equal(crawlChanges([], 1), null);
assert.deepEqual(crawlChanges([{ since: 1, lastSeen: 1 }, { since: 1, lastSeen: 2 }, { since: 2, lastSeen: 2 }], 2), { added: 1, removed: 1 });

console.log('pages-overview-data: all checks passed');
