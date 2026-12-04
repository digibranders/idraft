/* global URL */
/**
 * Checks that the reads of fo-data.js agree with each other, so a number on the Fan-out queries page cannot contradict
 * another. Run: node design-preview/fo-data.check.mjs
 */
import assert from 'node:assert/strict';
import { stdout } from 'node:process';
import { HISTOGRAM_BINS, OWN_DOMAIN, PLATFORM_IDS, addedWords, histogramOf, pageRows, promptRows, queryRows, summaryOf } from './fo-data.js';
import { readFileSync } from 'node:fs';
import { RAW } from './fo-raw.js';

const fixture = JSON.parse(readFileSync(new URL('../../../fixtures/ai-prompts/eventus-security.json', import.meta.url), 'utf8'));

const sum = (list) => list.reduce((total, value) => total + value, 0);

for (const platform of ['all', ...PLATFORM_IDS]) {
  const summary = summaryOf(platform);
  const bins = histogramOf(platform);
  const queries = queryRows(platform);
  const prompts = promptRows(platform);

  assert.equal(bins.length, HISTOGRAM_BINS.length);
  assert.equal(sum(bins), summary.answers, `${platform}: the histogram holds every answer`);
  assert.equal(summary.answers - bins[0], summary.searched, `${platform}: answers that searched`);
  assert.ok(summary.ownCited <= summary.ownRetrieved && summary.ownRetrieved <= summary.searched, `${platform}: cited within retrieved within searched`);
  assert.equal(summary.distinct, queries.length);
  assert.ok(summary.fresh <= summary.distinct);
  for (const row of prompts) assert.ok(row.steady === null || (row.steady >= 0 && row.steady <= 1), `${row.text}: same every run is a share`);
  // The platforms never word a search alike, so the share is judged per platform: it must not fall to 0 when both search
  if (platform === 'all') assert.ok(prompts.some((row) => row.steady > 0 && PLATFORM_IDS.every((id) => row.queries.some((query) => query.byPlatform[id] > 0))), 'a prompt both platforms search can still fan out the same way every run');

  for (const row of queries) {
    assert.ok(row.answers >= 1 && row.answers <= summary.searched, `${row.text}: answers within the answers that searched`);
    assert.ok(row.ownCited <= row.ownRetrieved && row.ownRetrieved <= row.answers, `${row.text}: your site`);
    assert.equal(sum(row.weekly.slice(4)), row.answers, `${row.text}: the weeks of the period add up`);
    assert.equal(row.isNew, sum(row.weekly.slice(0, 4)) === 0, `${row.text}: new means not issued before the period`);
    for (const page of row.pages) assert.ok(page.cited <= page.retrieved && page.retrieved <= row.answers, `${row.text}: ${page.url}`);
  }

  assert.equal(sum(prompts.map((row) => row.answers)), summary.answers, `${platform}: prompts hold every answer`);
  assert.equal(sum(prompts.map((row) => row.searched)), summary.searched);
  assert.equal(prompts.filter((row) => row.searched === 0).length, summary.neverSearched);

  for (const level of ['domain', 'page']) {
    for (const row of pageRows(platform, level)) assert.ok(row.cited <= row.retrieved && row.retrieved <= summary.searched, `${platform} ${level} ${row.id}`);
  }
  const own = pageRows(platform, 'domain').find((row) => row.domain === OWN_DOMAIN);
  assert.equal(own?.retrieved ?? 0, summary.ownRetrieved, `${platform}: your domain row matches the strip`);
  assert.equal(own?.cited ?? 0, summary.ownCited);
  for (const entry of addedWords(platform)) assert.ok(entry.queries <= entry.of);
}

// The capture: only prompts of the Eventus project, in their own words, both platforms each, clean addresses
const known = new Map(fixture.prompts.map((prompt) => [prompt.key, prompt.text]));
const invented = fixture.competitors.flatMap((competitor) => competitor.aliases);
assert.equal(OWN_DOMAIN, fixture.project.host, 'the page is about the Eventus project');
for (const [id, entry] of Object.entries(RAW.prompts)) {
  assert.equal(entry.text, known.get(id), `${id}: a captured prompt is a prompt of the project`);
  assert.ok(!invented.some((name) => entry.text.includes(name)), `${id}: no prompt names a company that does not exist`);
  for (const platform of PLATFORM_IDS) {
    assert.ok(Array.isArray(entry[platform]?.q) && Array.isArray(entry[platform]?.p), `${id}: ${platform} was captured`);
    for (const [url, cited] of entry[platform].p) {
      assert.match(url, /^https:\/\/[^/?#\s]+\/[^?#\s]*$/, `${id}: ${url} is a clean address`);
      assert.ok(!/vertexaisearch|grounding-api-redirect/.test(url), `${id}: ${url} is the publisher's page, not a redirect`);
      assert.ok(cited === 0 || cited === 1);
    }
  }
}
assert.ok(!/authorization|password|Basic /i.test(JSON.stringify(RAW)), 'the capture holds no sign-in');
// Your site is real here: the capture itself brought its pages back, nothing places them
assert.ok(Object.values(RAW.prompts).some((entry) => PLATFORM_IDS.some((platform) => entry[platform].p.some(([url]) => url.startsWith(`https://${OWN_DOMAIN}/`)))), 'the capture retrieved a page of your site');

// The two platforms add up to All for counts of answers (a fan-out query both issue counts once in All)
const [all, ...each] = ['all', ...PLATFORM_IDS].map(summaryOf);
assert.equal(sum(each.map((entry) => entry.answers)), all.answers);
assert.equal(sum(each.map((entry) => entry.searched)), all.searched);
assert.ok(all.distinct <= sum(each.map((entry) => entry.distinct)));

stdout.write(`fo-data: ok (${all.answers} answers, ${all.searched} ran a search, ${all.distinct} fan-out queries)\n`);
