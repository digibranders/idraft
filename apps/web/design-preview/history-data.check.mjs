/* global console */
/**
 * Self-check of the History data (history-data.js): run `node design-preview/history-data.check.mjs` from apps/web.
 * It reads every live page of the sample crawl and checks that a history is stable, in order, and holds the cases the tab
 * must show.
 */
import assert from 'node:assert/strict';
import { pages } from './il-data.js';
import { SNAPSHOTS, TEMPLATE_AT, historyOf, snapshotDates } from './history-data.js';

const end = new Date('2026-11-17T14:30:00Z');
const live = pages.filter((page) => page.status === 200);
assert.equal(snapshotDates(end).length, SNAPSHOTS);
assert.equal(snapshotDates(end).at(-1).getTime(), end.getTime());

const histories = live.map((page, index) => historyOf(page, { end, tracked: index % 3 === 0 }));
histories.forEach((history, index) => {
  const path = live[index].path;
  assert.equal(history.readable, true, path);
  assert.deepEqual(historyOf(live[index], { end, tracked: index % 3 === 0 }), history, `${path}: same history twice`);
  const dates = history.versions.map((version) => version.date.getTime());
  assert.deepEqual([...dates].sort((a, b) => b - a), dates, `${path}: newest first`);
  assert.equal(history.versions.at(-1).kind, 'first', `${path}: the oldest version is the first sight`);
  assert.equal(history.versions.filter((version) => version.kind === 'first').length, 1, `${path}: one first sight`);
  assert.ok(history.versions.every((version) => (version.kind === 'content') === (version.changes.length > 0)), `${path}: only a content version lists changes`);
  assert.equal(history.changes, history.versions.filter((version) => version.kind === 'content').length, `${path}: the count matches`);
  assert.equal(history.lastChange?.getTime() ?? null, history.versions.find((version) => version.kind === 'content')?.date.getTime() ?? null, `${path}: last change is the newest content version`);
  if (history.declared && history.lastChange) assert.ok(history.declared.date <= history.lastChange, `${path}: the page declares an edit before the crawl that sees it`);
  if (index % 3 !== 0) assert.equal(history.google, null, `${path}: Google's crawl date only for pages in Monitoring`);
});

assert.ok(histories.some((history) => history.changes === 0), 'a page with no change seen');
assert.ok(histories.some((history) => history.changes >= 2), 'a page changed more than once');
assert.ok(histories.some((history) => history.versions.some((version) => version.kind === 'template')), 'a site-wide template change');
assert.ok(histories.some((history) => history.firstSeen > history.historyStarts), 'a page newer than the oldest snapshot');
assert.ok(histories.some((history) => history.google?.behind), 'a page Google has not crawled since its change');
assert.ok(histories.some((history) => history.google && !history.google.behind), 'a page Google crawled after its change');
assert.ok(histories.some((history) => history.declared === null), 'a page that declares no date');
assert.ok(TEMPLATE_AT > 0 && TEMPLATE_AT < SNAPSHOTS);

const gone = pages.find((page) => page.status === 404);
assert.deepEqual(historyOf(gone, { end, tracked: false }), { readable: false, why: 'error', status: 404 });
assert.equal(historyOf(pages.find((page) => page.status === 301), { end, tracked: false }).why, 'redirect');

console.log(`history-data: ${live.length} pages read, all checks passed`);
