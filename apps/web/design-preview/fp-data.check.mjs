/* global console */
/**
 * Checks the Site footprint data against the totals DataForSEO returned for the same read (target_metrics,
 * top_mentioned_domains and multi_target_metrics, 2026-12-02). Run: node design-preview/fp-data.check.mjs
 */
import assert from 'node:assert/strict';
import { RAW } from './fp-raw.js';
import { PROJECT_SITE, coDomains, dataOf, demandBands, hasRead, lastSeenMonths, monthly, ownPages, sections, sourceMix, summary, useBrand } from './fp-data.js';
import { RAW as CLEANSTART } from './fp-raw-cleanstart.js';

const google = summary('google');
assert.equal(google.answers, 82, 'answers citing the site, Google AI Overview, India');
assert.equal(google.volume, 108930, 'modeled AI search volume of those answers');
const chat = summary('chat_gpt');
assert.equal(chat.answers, 12, 'answers citing the site, ChatGPT, United States');
assert.equal(chat.volume, 1645);

// The domain list agrees with the API's own top_mentioned_domains rows
const domains = new Map(coDomains('google').map((entry) => [entry.domain, entry]));
RAW.coDomains.slice(0, 10).forEach(([domain, answers]) => {
  // The page shows hosts without "www.", the API keeps it
  assert.equal(domains.get(domain.replace(/^www\./, ''))?.answers, answers, `${domain} appears in ${answers} answers`);
});
assert.equal(domains.size - 1 /* the site itself */ <= RAW.domainCount.google, true);

// 27 distinct links in the raw answers, 19 pages once "#:~:text=" fragment links count as their page
assert.equal(ownPages('google').length, 19, 'distinct pages of the site cited in Google AI Overview');
// The API counted 18 for /cybersecurity/cyber-law/; two more answers cite it through a "#:~:text=" link
assert.equal(ownPages('google')[0].answers, 20);
assert.equal(monthly('google').length, 16, 'Aug 2025 to Nov 2026');

// All platforms: answers add up, modeled demand does not, and every split adds back to its whole
const everything = summary('all');
assert.equal(everything.answers, google.answers + chat.answers);
assert.equal(everything.volume, null, 'modeled demand of two algorithms is never added');
assert.equal(ownPages('all').length, 26, '19 pages in Google AI Overview and 8 in ChatGPT, 1 in both');
assert.equal(sourceMix('all').counts.reduce((a, b) => a + b, 0), sourceMix('google').total + sourceMix('chat_gpt').total);
assert.equal(demandBands('all').flatMap((band) => band.counts).reduce((a, b) => a + b, 0), everything.answers);
assert.equal(lastSeenMonths('all').flatMap((month) => month.series.map((series) => series.answers)).reduce((a, b) => a + b, 0), everything.answers);
assert.equal(sections('google').reduce((sum, part) => sum + part.pages, 0), google.pages, 'every cited page sits in one part of the site');
assert.equal(dataOf('gemini_web'), null);
assert.equal(dataOf('chatgpt_web'), 'chat_gpt');

// Another site, read on its own: the answers equal the totals the API returned, and only its own pages count as its pages
assert.equal(hasRead('cleanstart.com'), true);
assert.equal(hasRead('example.org'), false);
useBrand('cleanstart.com');
assert.equal(summary('google').answers, CLEANSTART.totals.google, 'answers citing cleanstart.com, Google AI Overview');
assert.equal(summary('chat_gpt').answers, CLEANSTART.totals.chat_gpt, 'answers citing cleanstart.com, ChatGPT');
assert.equal(sourceMix('all').counts[0], 15, 'links to cleanstart.com in the sampled answers');
assert.equal(sourceMix('all').counts[1], 0, 'no tracked competitor belongs to this read');
assert.equal(ownPages('all').every((page) => page.url.includes('cleanstart.com')), true);
useBrand(PROJECT_SITE);
assert.equal(summary('google').answers, 82, 'back on the project site');
console.log('fp-data checks passed', JSON.stringify({ pages: google.pages, topShare: google.topShare, domains: google.domains, recent: google.recent }));
