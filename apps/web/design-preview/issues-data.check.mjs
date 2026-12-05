/* global console */
/**
 * Self-check of the Issues data (issues-data.js): run `node design-preview/issues-data.check.mjs` from apps/web.
 * It runs the checks on a ten-page site with one known case of each problem, and checks that sample checks and the
 * Cannibalization link never reach the totals.
 */
import assert from 'node:assert/strict';
import { CHECKS, SEVERITIES, SOURCES, TABS, runAudit, sampleClicks, sortResults, summary } from './issues-data.js';

const page = (id, path, extra = {}) => ({ id, path, title: `A title of a sensible length for ${id}`, status: 200, indexable: true, reason: '', inSitemap: true, ...extra });
const pages = [
  page('home', '/'),
  page('a', '/services', { title: 'Services' }),
  page('b', '/pricing', { title: 'Shared title of two different pages here' }),
  page('c', '/Plans_Old', { title: 'Shared title of two different pages here', inSitemap: false }),
  page('gone', '/gone', { status: 404 }),
  page('hop1', '/old', { status: 301, redirect: 'hop2', inSitemap: false }),
  page('hop2', '/older', { status: 301, redirect: 'a', inSitemap: false }),
  page('dead', '/dead-end', { status: 301, redirect: 'gone', inSitemap: false }),
  page('copy', '/services-copy', { indexable: false, reason: 'canonical', canonical: 'https://example.com/services/' }),
  page('lost', '/lost', { title: '' }),
  page('deep', '/a/b/c/d'),
];
const links = [
  ['home', 'a', 'content'], ['home', 'b', 'navigation'], ['home', 'c', 'content'], ['a', 'gone', 'content'], ['a', 'hop1', 'content'],
  ['b', 'copy', 'content'], ['b', 'deep', 'content'], ['c', 'a', 'content'],
].map(([from, to, placement]) => ({ from, to, placement, rel: 'follow' }));
const byId = (id) => pages.find((candidate) => candidate.id === id);
const site = {
  pages,
  byId,
  outs: (id) => links.filter((link) => link.from === id),
  ins: (id, scope) => links.filter((link) => link.to === id && (scope === 'all' || link.placement === 'content')),
  depth: { home: 0, a: 1, b: 1, c: 1, deep: 4 },
};

const results = runAudit(site);
const found = (id) => results.find((result) => result.id === id).findings.map((finding) => finding.page.id).sort();

assert.deepEqual(found('status-4xx'), ['gone']);
assert.deepEqual(found('status-5xx'), []);
assert.deepEqual(found('redirect-broken'), ['dead']);
assert.deepEqual(found('redirect-chain'), ['hop1']);
assert.deepEqual(found('redirect-pages'), ['dead', 'hop1', 'hop2']);
assert.deepEqual(found('links-to-redirect'), ['a']);
assert.deepEqual(found('broken-internal-links'), ['a']);
assert.deepEqual(found('canonical-elsewhere'), ['copy']);
assert.deepEqual(found('canonical-broken'), [], 'a canonical with a trailing slash still finds the live page');
assert.deepEqual(found('sitemap-broken'), ['gone']);
assert.deepEqual(found('sitemap-nonindexable'), ['copy']);
assert.deepEqual(found('not-in-sitemap'), ['c']);
assert.deepEqual(found('orphans'), ['lost']);
assert.deepEqual(found('editorial-orphans'), ['b'], 'linked from the menu only');
assert.deepEqual(found('links-to-nonindexable'), ['b']);
assert.deepEqual(found('deep-pages'), ['deep']);
assert.deepEqual(found('title-missing'), ['lost']);
assert.deepEqual(found('title-duplicate'), ['b', 'c']);
assert.deepEqual(found('title-short'), ['a']);
assert.deepEqual(found('url-format'), ['c']);
assert.equal(results.find((result) => result.id === 'broken-internal-links').findings[0].detail, 'Links to /gone (404)');

// Every check is complete and belongs to a known tab and severity
const ids = new Set();
for (const check of CHECKS) {
  assert.ok(!ids.has(check.id), `${check.id} is listed once`);
  ids.add(check.id);
  assert.ok(TABS.some((tab) => tab.id === check.tab), `${check.id}: known tab`);
  assert.ok(SEVERITIES.some((severity) => severity.id === check.severity), `${check.id}: known severity`);
  assert.ok(SOURCES.some((source) => source.id === (check.source ?? 'crawl')), `${check.id}: known place it is found`);
  // What the stored crawl cannot know (clicks, visits, ranks, citations) is never passed off as a crawl result
  if (check.find) assert.equal(check.source ?? 'crawl', 'crawl', `${check.id}: a check that runs on the crawl is found by the crawl`);
  assert.ok(check.name && check.why && check.fix && check.category, `${check.id}: has its texts`);
  assert.equal([check.find, check.sample, check.link].filter(Boolean).length, 1, `${check.id}: exactly one way to be found`);
  // 8211 and 8212 are the en and em dash: the writing rules ban both in visible text
  assert.ok(![8211, 8212].some((code) => `${check.name}${check.why}${check.fix}`.includes(String.fromCharCode(code))), `${check.id}: no long dashes`);
}

// Sample checks mark the same pages on every run, and only pages their name can be true of
const again = runAudit(site);
for (const result of results.filter((candidate) => candidate.kind === 'sample')) {
  assert.deepEqual(result.findings.map((finding) => finding.page.id), again.find((other) => other.id === result.id).findings.map((finding) => finding.page.id));
  if (result.among === 'unreachable') assert.ok(result.findings.every((finding) => finding.page.status !== 200 && finding.detail === `Returns ${finding.page.status}`), `${result.id}: only pages that do not return 200`);
  else assert.ok(result.findings.every((finding) => finding.page.status === 200), `${result.id}: only live pages`);
  if (result.among === 'orphans') assert.ok(result.findings.every((finding) => site.ins(finding.page.id, 'all').length === 0), `${result.id}: only pages with no links in`);
}

// Clicks: the same for a page on every run, never negative, summed per check, and the pages with the most come first
for (const result of results) {
  assert.equal(result.clicks, result.findings.reduce((sum, finding) => sum + finding.clicks, 0), `${result.id}: clicks add up`);
  result.findings.forEach((finding, index) => {
    assert.equal(finding.clicks, sampleClicks(finding.page));
    assert.ok(Number.isInteger(finding.clicks) && finding.clicks >= 0);
    if (index > 0) assert.ok(result.findings[index - 1].clicks >= finding.clicks, `${result.id}: most clicks first`);
  });
}

// The totals count pages once and leave out the link to Cannibalization
const totals = summary(results, pages.length);
const ran = results.filter((result) => result.kind !== 'link');
const pagesOf = (list) => new Set(list.flatMap((result) => result.findings.map((finding) => finding.page.id))).size;
assert.equal(totals.pages, 11);
assert.equal(totals.checks, CHECKS.filter((check) => !check.link).length);
assert.equal(totals.error, pagesOf(ran.filter((result) => result.severity === 'error')));
assert.ok(totals.error >= new Set([...found('status-4xx'), ...found('redirect-broken'), ...found('sitemap-broken'), ...found('broken-internal-links'), ...found('title-missing')]).size);
assert.ok(totals.withIssue <= totals.pages && totals.withIssue >= totals.error);
assert.equal(totals.passed + ran.filter((result) => result.findings.length > 0).length, totals.checks);
const flooded = summary(results.map((result) => (result.kind === 'link' ? { ...result, findings: pages.map((each) => ({ page: each, detail: '' })) } : result)), pages.length);
assert.deepEqual(flooded, totals, 'the link to Cannibalization never moves a total');

// The table order keeps a category together, the most severe first
const ordered = sortResults(results);
const categories = ordered.map((result) => result.category);
assert.deepEqual([...new Set(categories)], categories.filter((category, index) => category !== categories[index - 1]), 'each category is one block');

console.log('issues-data: all checks passed');
