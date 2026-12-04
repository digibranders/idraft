/* global fetch, AbortSignal, URL, btoa */
/**
 * One-off capture for the Fan-out queries preview: asks ChatGPT and Gemini each prompt of the Eventus project once,
 * through DataForSEO, and writes what they searched and what they brought back to fo-raw.js. The prompts are those of
 * fixtures/ai-prompts/eventus-security.json, the project the app's dev seed loads; a prompt that names one of that
 * fixture's invented competitors is left out, because no real answer can know the company.
 *
 * ChatGPT is read from its app (LLM Scraper, Live, the prompt's own country, English, search not forced, as the backend asks it):
 * `fan_out_queries`, `search_results` (every page retrieved) and `sources` (the pages cited). Gemini is read through
 * its API (LLM Responses, Live, web search on): `fan_out_queries` and the pages its answer cites (`annotations`); the
 * API lists no page it retrieved and left out. Addresses lose their query string. The answer text is not kept.
 *
 * Usage, from apps/web (the sign-in is read from the environment and never printed):
 *   node --env-file=<repository>/backend/.env design-preview/fo-capture.mjs --work <scratch>/fo-capture.json [--limit 6] [--dump]
 *
 * The run stops at the first sign-in or balance error. It is resumable: what the work file holds is not asked again.
 * Cost on 2026-12-04: $0.004 an answer for ChatGPT and about $0.031 for Gemini (Google's charge for its searches).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { argv, env, exit, stdout } from 'node:process';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(readFileSync(join(here, '../../../fixtures/ai-prompts/eventus-security.json'), 'utf8'));
const invented = fixture.competitors.flatMap((competitor) => competitor.aliases);
const parentOf = (slug) => fixture.topics.find((topic) => topic.slug === slug || topic.children.some((child) => child.slug === slug))?.name ?? 'No topic';
const PROMPTS = fixture.prompts
  .filter((prompt) => !invented.some((name) => prompt.text.includes(name)))
  .map((prompt) => ({ id: prompt.key, text: prompt.text, country: prompt.country, topic: parentOf(prompt.topics[0]) }));
/** DataForSEO location codes of the countries the project asks in. */
const LOCATION = { IN: 2356, AE: 2784, SA: 2682 };
const flag = (name) => (argv.includes(`--${name}`) ? (argv[argv.indexOf(`--${name}`) + 1] ?? '') : null);
const LIMIT = Number(flag('limit') ?? PROMPTS.length);
const WORK = flag('work');
const DUMP = argv.includes('--dump');
const ONLY = flag('only');
const CONCURRENCY = 4;
const API = 'https://api.dataforseo.com/v3/ai_optimization';
const say = (line) => stdout.write(`${line}\n`);

if (!env.DATAFORSEO_LOGIN || !env.DATAFORSEO_PASSWORD) {
  say('DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD are not set: run with node --env-file=<repository>/backend/.env');
  exit(1);
}
if (!WORK) {
  say('Pass --work <file>: where the run keeps its progress');
  exit(1);
}
const headers = { 'content-type': 'application/json', authorization: `Basic ${btoa(`${env.DATAFORSEO_LOGIN.trim()}:${env.DATAFORSEO_PASSWORD}`)}` };

/** Errors that will not go away by asking the next prompt: sign-in, balance, a wrong request. */
class Stop extends Error {}

/** One DataForSEO call: the task's first result and what the task cost. */
async function call(path, task) {
  const response = await fetch(`${API}/${path}`, { method: task ? 'POST' : 'GET', headers, body: task ? JSON.stringify([task]) : undefined, signal: AbortSignal.timeout(180_000) });
  const body = await response.json().catch(() => ({}));
  const code = body.status_code ?? response.status * 100;
  if (code !== 20000) {
    const message = `DataForSEO answered ${code}: ${String(body.status_message ?? response.statusText).slice(0, 200)}`;
    if (code >= 40100 && code < 40400) throw new Stop(message);
    throw new Error(message);
  }
  const done = body.tasks?.[0] ?? {};
  if (done.status_code !== 20000) {
    const message = `Task answered ${done.status_code}: ${String(done.status_message).slice(0, 200)}`;
    if (done.status_code >= 40100 && done.status_code < 40400) throw new Stop(message);
    throw new Error(message);
  }
  return { result: done.result?.[0] ?? {}, results: done.result ?? [], cost: done.cost ?? 0 };
}

/** An address without its query string and fragment, which carry tracking and nothing the page needs. */
function clean(address) {
  try {
    const url = new URL(address);
    return /^https?:$/.test(url.protocol) ? `https://${url.host.replace(/^www\./, '')}${url.pathname}` : null;
  } catch {
    return null;
  }
}

/** Pages as [address, cited], each once: a page is cited when any mention of it is. */
function pagesOf(entries) {
  const pages = [];
  entries.forEach(([address, cited]) => {
    const url = address ? clean(address) : null;
    if (!url) return;
    const known = pages.find((page) => page[0] === url);
    if (known) known[1] ||= cited;
    else pages.push([url, cited]);
  });
  return pages;
}
const queriesOf = (list) => [...new Set((list ?? []).map((query) => String(query).trim()).filter(Boolean))];

// Through DataForSEO, gemini-3.8-flash answered without searching (web_search false) on 2026-12-04; this one searches
const geminiModel = flag('gemini-model') ?? 'gemini-3.5-flash-lite';

const ASK = {
  async chatgpt(prompt) {
    const { result, cost } = await call('chat_gpt/llm_scraper/live/advanced', { keyword: prompt.text, location_code: LOCATION[prompt.country], language_code: 'en' });
    const cited = (result.sources ?? []).map((source) => [source.url, 1]);
    const retrieved = (result.search_results ?? []).map((entry) => [entry.url, 0]);
    if (DUMP) say(JSON.stringify({ platform: 'chatgpt', prompt: prompt.text, cost, model: result.model, keys: Object.keys(result), fan_out_queries: result.fan_out_queries, sources: cited.length, search_results: retrieved.length, firstSources: cited.slice(0, 3), firstResults: retrieved.slice(0, 3) }, null, 1));
    return { q: queriesOf(result.fan_out_queries), p: pagesOf([...cited, ...retrieved]), cost, model: result.model };
  },
  async gemini(prompt) {
    const { result, cost } = await call('gemini/llm_responses/live', { user_prompt: prompt.text, model_name: geminiModel, web_search: true });
    const annotations = (result.items ?? []).flatMap((item) => item.sections ?? []).flatMap((section) => section.annotations ?? []);
    // `url` is a Vertex redirect; `direct_url` is the publisher's page. Without it the title names the domain.
    const cited = annotations.map((note) => [note.direct_url ?? (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(note.title ?? '') ? `https://${note.title}/` : null), 1]);
    if (DUMP) say(JSON.stringify({ platform: 'gemini', prompt: prompt.text, cost, money_spent: result.money_spent, model: result.model_name, keys: Object.keys(result), fan_out_queries: result.fan_out_queries, annotations: annotations.length, first: annotations.slice(0, 3).map((note) => ({ title: note.title, url: String(note.url).slice(0, 60), direct_url: note.direct_url })) }, null, 1));
    return { q: queriesOf(result.fan_out_queries), p: pagesOf(cited), cost, model: result.model_name };
  },
};
const PLATFORMS = Object.keys(ASK).filter((platform) => !ONLY || ONLY === platform);

const work = existsSync(WORK) ? JSON.parse(readFileSync(WORK, 'utf8')) : { prompts: {}, failed: {} };
// A --limit takes prompts spread over the whole list, so every group is in a small run
const wanted = Array.from({ length: Math.min(LIMIT, PROMPTS.length) }, (_, index) => PROMPTS[Math.floor((index * PROMPTS.length) / Math.min(LIMIT, PROMPTS.length))]);
const queue = wanted.flatMap((prompt) => PLATFORMS.filter((platform) => !work.prompts[prompt.id]?.[platform]).map((platform) => ({ prompt, platform })));
say(`${wanted.length} prompts on ${PLATFORMS.join(' and ')} (${geminiModel}): ${queue.length} answers to ask`);

let stopped = null;
let asked = 0;
async function worker() {
  while (queue.length > 0 && !stopped) {
    const { prompt, platform } = queue.shift();
    const key = `${prompt.id}.${platform}`;
    try {
      const answer = await ASK[platform](prompt);
      // Read the prompt's entry after the wait: the other platform's answer may have arrived meanwhile
      work.prompts[prompt.id] = { ...work.prompts[prompt.id], [platform]: answer };
      work.failed = Object.fromEntries(Object.entries(work.failed).filter(([id]) => id !== key));
    } catch (error) {
      if (error instanceof Stop) stopped = error.message;
      else work.failed[key] = String(error.message).slice(0, 200);
    }
    writeFileSync(WORK, JSON.stringify(work));
    asked += 1;
    if (asked % 25 === 0) say(`${asked} asked, ${queue.length} to go`);
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

const answers = Object.values(work.prompts).flatMap((entry) => Object.values(entry));
const cost = answers.reduce((sum, answer) => sum + answer.cost, 0);
say(`${answers.length} answers captured, ${Object.keys(work.failed).length} failed, ${answers.filter((answer) => answer.q.length > 0).length} ran a search, cost $${cost.toFixed(3)}`);
Object.entries(work.failed).slice(0, 5).forEach(([key, message]) => say(`  failed ${key}: ${message}`));
if (stopped) {
  say(`Stopped: ${stopped}`);
  exit(1);
}
if (DUMP) exit(0);

const modelOf = (platform) => Object.values(work.prompts).map((entry) => entry[platform]?.model).find(Boolean) ?? null;
// Only prompts both platforms answered go to the page, so the two can be compared prompt by prompt
const complete = Object.entries(work.prompts).filter(([, entry]) => Object.keys(ASK).every((platform) => entry[platform]));
const raw = {
  fetched: new Date().toISOString().slice(0, 10),
  cost: Number(cost.toFixed(3)),
  models: { chatgpt: modelOf('chatgpt'), gemini: modelOf('gemini') },
  prompts: Object.fromEntries(
    complete.map(([id, entry]) => {
      const { text, topic, country } = PROMPTS.find((prompt) => prompt.id === id);
      return [id, { text, topic, country, ...Object.fromEntries(Object.keys(ASK).map((platform) => [platform, { q: entry[platform].q, p: entry[platform].p }])) }];
    }),
  ),
};
const header = `/**
 * Real data for the Fan-out queries page, read through DataForSEO on ${raw.fetched}: each prompt of the Eventus project
 * (fixtures/ai-prompts/eventus-security.json) asked once on ChatGPT (LLM Scraper, the prompt's country, English) and once
 * on Gemini (LLM Responses, the Gemini API with web search). Per prompt: its text, topic and country, and per platform
 * \`q\` the fan-out queries it ran and \`p\` the pages as [address, cited in the answer].
 * ChatGPT lists every page it retrieved; the Gemini API lists only the pages it cites. One-off capture for the preview
 * by fo-capture.mjs. Generated, do not edit by hand.
 */
`;
writeFileSync(join(here, 'fo-raw.js'), `${header}export const RAW = ${JSON.stringify(raw)};\n`);
say(`Wrote fo-raw.js (${complete.length} prompts)`);
