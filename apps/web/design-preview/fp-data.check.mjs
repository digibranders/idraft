/**
 * Checks the Site footprint data against the totals DataForSEO returned for the same read (target_metrics,
 * top_mentioned_domains and multi_target_metrics, 2026-12-02). Run: node design-preview/fp-data.check.mjs
 */
import assert from 'node:assert/strict';
import { RAW } from './fp-raw.js';
import { coDomains, monthly, ownPages, summary } from './fp-data.js';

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
console.log('fp-data checks passed', JSON.stringify({ pages: google.pages, topShare: google.topShare, domains: google.domains, recent: google.recent }));
