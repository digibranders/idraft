/* global console */
/**
 * Self-check of the Prompts fixture (prompts-data.js): run `node design-preview/prompts-data.check.mjs` from apps/web.
 * It checks that the fixture is the Eventus project, that every topic has what the pages look up by topic name, and
 * that the fitted counts read as the Overview does.
 */
import assert from 'node:assert/strict';
import { COMPETITORS, ENGINES, OWN, OWN_DOMAIN, PROMPTS, TOPIC_PARENT, groupRate, linkedKeywordOf, seoOf, topicKeywords, topicsOf } from './prompts-data.js';

assert.equal(OWN, 'Eventus Security');
assert.equal(OWN_DOMAIN, 'eventussecurity.com');
assert.deepEqual(COMPETITORS.map((competitor) => competitor.token), ['chart-2', 'chart-3', 'chart-4', 'chart-5', 'chart-6']);

const inPanel = (panel) => PROMPTS.filter((prompt) => prompt.panel === panel);
assert.deepEqual([PROMPTS.length, inPanel('Core').length, inPanel('Brand watch').length, inPanel('Discovery').length], [72, 54, 7, 11]);
assert.equal(new Set(PROMPTS.map((prompt) => prompt.text)).size, PROMPTS.length, 'no prompt twice');

// A topic name is the key of several lookups; a missing one would show as NaN or an empty cell, not as an error
const topics = Object.keys(TOPIC_PARENT);
assert.equal(topics.length, 22);
assert.equal(new Set(Object.values(TOPIC_PARENT)).size, 7);
assert.equal(topicsOf(PROMPTS).length, topics.length, 'every topic has prompts');
for (const name of topics) {
  assert.equal(topicKeywords(name).length, 3, `keywords of ${name}`);
  assert.ok(Number.isFinite(seoOf(name).visibility), `search figures of ${name}`);
}

const named = [OWN, ...COMPETITORS.map((competitor) => competitor.name)].map((name) => name.toLowerCase());
for (const prompt of PROMPTS) {
  assert.ok(prompt.topic in TOPIC_PARENT, `topic of ${prompt.id}`);
  assert.ok(Number.isFinite(prompt.strength), `strength of ${prompt.id}`);
  // Non-branded prompts never name the brand or a competitor
  if (!prompt.branded) assert.ok(!named.some((name) => prompt.text.toLowerCase().includes(name)), `"${prompt.text}" names a brand`);
  for (const { code } of ENGINES) {
    const counts = prompt.engines[code];
    assert.ok(Number.isInteger(counts.n) && counts.mention <= counts.n && counts.citation <= counts.n, `counts of ${prompt.id} on ${code}`);
    assert.equal(counts.competitors.length, COMPETITORS.length);
  }
  if (prompt.linked) assert.ok(linkedKeywordOf(prompt).keyword, `linked keyword of ${prompt.id}`);
}

// The strip reads the prompt-weighted rate of the core panel: the same percentages as the Overview tiles
const percent = (code, metric) => Math.round(groupRate(inPanel('Core'), code, metric).rate * 100);
assert.deepEqual(['chatgpt_web', 'gemini_web', 'google_ai_mode', 'google_ai_overview'].map((code) => percent(code, 'mention')), [34, 29, 41, 16]);
assert.deepEqual(['chatgpt_web', 'gemini_web', 'google_ai_mode', 'google_ai_overview'].map((code) => percent(code, 'citation')), [21, 14, 33, 41]);

console.log(`ok: ${PROMPTS.length} prompts in ${topics.length} topics, ${COMPETITORS.length} competitors`);
