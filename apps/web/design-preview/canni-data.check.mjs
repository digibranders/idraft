/* global console */
/**
 * Self-check of the Cannibalization and Switching data (canni-data.js): run `node design-preview/canni-data.check.mjs`
 * from apps/web. It checks that the detector classes follow the rules of docs/08 section 9.3, that a grouped
 * sub-result never counts as co-ranking, that a one-check change is not a switch, and that the strips agree with the rows.
 */
import assert from 'node:assert/strict';
import { DAYS, FLIP_DAYS, MIN_CHECKS, analyse, conflictHeadline, isConflict, keywordRows, pairRows, switchEvents, switchHeadline, weeklySwitches } from './canni-data.js';

for (const device of ['desktop', 'mobile']) {
  for (const days of [14, 30, 90]) {
    const rows = keywordRows({ device, group: 'all', days });
    const headline = conflictHeadline(rows);
    assert.equal(headline.conflicts.value, headline.likely.value + headline.co.value + headline.unstable.value, 'the three classes add up to the conflicts');
    assert.equal(rows.filter(isConflict).length, headline.conflicts.value);

    for (const row of rows) {
      const { now } = row;
      if (now.verdict === 'likely') {
        assert.ok(now.pages.filter((page) => page.best > 0).length >= 2, `${row.keyword}: likely needs two ranking pages`);
        assert.ok(now.switchRate >= 0.2 && now.penalty >= 3, `${row.keyword}: likely needs a switch rate of 0.2 and a penalty of 3`);
      }
      if (now.verdict === 'co_ranking') assert.ok(now.coRate >= 0.5, `${row.keyword}: co-ranking needs half the checks`);
      if (now.verdict === 'unstable') assert.ok(now.switchRate >= 0.2 && now.penalty < 3, `${row.keyword}: unstable is a switch rate without a penalty`);
      if (now.verdict === 'insufficient') assert.ok(now.rankedChecks > 0 && now.rankedChecks < MIN_CHECKS);
      if (now.verdict === 'unranked') assert.equal(now.rankedChecks, 0);
      assert.ok(now.penalty >= 0, `${row.keyword}: the penalty is never negative`);
      // Events are in time order, each one leaves the page the last one reached
      now.events.forEach((event, index) => {
        assert.notEqual(event.from, event.to);
        if (index > 0) assert.equal(event.from, now.events[index - 1].to, `${row.keyword}: a switch starts where the last one ended`);
      });
      assert.equal(now.strip.length, days, 'one strip cell per check');
    }

    const events = switchEvents(rows);
    const strip = switchHeadline(rows);
    assert.equal(strip.switches.value, events.length);
    assert.equal(strip.improved + strip.dropped + events.filter((entry) => entry.change === 0).length, events.length);
    assert.equal(weeklySwitches(events, days).reduce((total, week) => total + week.improved + week.same + week.dropped, 0), events.length, 'every switch is in a week');
    pairRows(rows).forEach((pair) => assert.equal(pair.aLeads + pair.bLeads, pair.keywords.length));
  }
}

// The Keywords page and this page agree on where a keyword stands today
const rows = keywordRows({ device: 'desktop', group: 'all', days: 30 });
assert.equal(rows.find((row) => row.keyword === 'soc providers').now.currentRank, 7);
// Grouped sub-result: a page under another result is not a second result
const grouped = rows.find((row) => row.keyword === 'soc providers').now;
assert.equal(grouped.coRate, 0);
assert.ok(grouped.groupedPages.length > 0);
assert.notEqual(grouped.verdict, 'co_ranking');
// The two keywords a production check found with two pages on both devices
assert.equal(rows.find((row) => row.keyword === 'best soc service provider').now.verdict, 'co_ranking');
// A single page that moves once is a switch, never a conflict
const moved = rows.find((row) => row.keyword === 'soc vendors');
assert.equal(moved.now.verdict, 'none');

// One odd reading between two equal ones is not a switch
const fake = (pages) => ({ checks: pages.map((page, d) => ({ d, readable: true, ranks: [{ page, rank: 5 }], grouped: [], best: { page, rank: 5 } })) });
const flicker = analyse(fake([...Array(12).fill('a'), 'b', ...Array(12).fill('a')]), 0, 25);
assert.equal(flicker.events.length, 0);
assert.equal(flicker.flickers, 1);
// A page that leaves and comes back inside FLIP_DAYS is a flip-flop
const back = analyse(fake([...Array(10).fill('a'), 'b', 'b', 'b', ...Array(10).fill('a')]), 0, 23);
assert.equal(back.events.length, 2);
assert.deepEqual(back.events.map((event) => event.revert), [false, true]);
assert.ok(back.events[1].d - back.events[0].d <= FLIP_DAYS);
// A change on the last check cannot be confirmed yet
assert.equal(analyse(fake([...Array(12).fill('a'), 'b']), 0, 13).events.length, 0);
assert.equal(DAYS, 90);

console.log('canni-data: all checks passed');
