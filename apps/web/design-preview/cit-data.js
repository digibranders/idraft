/**
 * Data of the Citations page (route #/citations): which pages AI answers cite, for which prompts, and where competitors
 * are cited while the own site is not.
 *
 * No DOM: this module loads in Node, which is how its totals are checked (cit-data.check.mjs). Every answer is one
 * observation of the Prompts fixture (prompts-data.js), so "cited" and "named" agree with the Prompts page. The pages an
 * answer cites (own pages, competitor pages, third-party pages) are drawn here with seeded randomness, so they are the
 * same on every load. In the app these come from the citation routes (C13).
 *
 * Counting rules (the page's info texts say the same):
 * - A citation is one URL in one answer's source list, counted once per answer.
 * - Rates over All platforms are the equal-weight average of the platforms, never pooled (spec D2 of the Overview).
 * - "Runs" is the last 1, 2 or 4 weekly runs. The change compares them with the same number of runs before them.
 */
import { equalWeightAverage, isDetectableChange } from './vendor/stats/index.js';
import { COMPETITORS, OWN, OWN_DOMAIN, observationsOf, seeded, shuffled } from './prompts-data.js';
import { competitorId, platformsIn, promptsIn } from './aiov-data.js';

export { OWN_DOMAIN };
export const OWN_NAME = OWN;
/** The weekly runs of the window (run index 0 to 3) and of the four runs before it. */
export const RUN_DAYS = ['Sep 7', 'Sep 14', 'Sep 21', 'Sep 28'];
const PREVIOUS_DAYS = ['Aug 10', 'Aug 17', 'Aug 24', 'Aug 31'];
export const RUN_CHOICES = [
  { id: 4, label: 'Last 4 runs' },
  { id: 2, label: 'Last 2 runs' },
  { id: 1, label: 'Last run' },
];
export const MAX_COMPETITORS = 5;
export const TRACKED = COMPETITORS.map((competitor) => ({ ...competitor, id: competitorId(competitor) }));
export const trackedOf = (id) => TRACKED.find((competitor) => competitor.id === id);
export const DEFAULT_COMPETITORS = TRACKED.slice(0, 3).map((competitor) => competitor.id);

const hashOf = (text) => [...text].reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) | 0, 7);
const rng = (text) => seeded(hashOf(text));
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// -------------------------------------------------------------------------------------------------
// Pages: own, competitor, third party

/** The own pages AI answers cite, and the topics each one answers. A page can serve several topics. */
const OWN_PAGES = [
  { path: '/managed-soc-service', title: '24/7 Managed SOC Services | Eventus Security', topics: ['24x7 SOC monitoring', 'SOC for banks', 'Vendor selection', 'OT and ICS security'] },
  { path: '/cybersecurity/india/mssp-companies', title: 'Top 10 MSSP Companies in India 2026: Compared', topics: ['SOC for banks', 'Vendor selection', 'MDR and MSSP'] },
  { path: '/india/managed-soc-for-bfsi', title: 'Managed SOC for BFSI: 24/7 Monitoring, RBI and SEBI Guide', topics: ['SOC for banks', 'RBI cyber framework', '24x7 SOC monitoring'] },
  { path: '/cybersecurity/mssp-vs-mdr', title: 'MSSP vs MDR in India: Differences and Which to Choose', topics: ['MDR and MSSP', 'Threat hunting and XDR'] },
  { path: '/cybersecurity/soc/pricing', title: 'SOC as a Service Pricing 2026: Models, Costs & Key Factors', topics: ['SOC pricing', 'Build or outsource'] },
  { path: '/cybersecurity/soc/in-house', title: 'In-House vs Outsourced SOC: Which Is Best for You?', topics: ['Build or outsource', 'SOC pricing'] },
  { path: '/incident-response', title: 'Incident Response Service - Eventus Security', topics: ['Ransomware response', 'DFIR retainers', 'Breach notification'] },
  { path: '/ransomware-combat', title: 'Ransomware Combat - Eventus Security', topics: ['Ransomware response'] },
  { path: '/red-teaming', title: 'Red Teaming Services | Eventus Security', topics: ['Red team exercises', 'Attack surface and vulnerabilities'] },
  { path: '/vulnerability-assessment-and-penetration-testing-vapt-services', title: 'VAPT Services | Vulnerability Assessment and Penetration Testing', topics: ['Penetration testing', 'Attack surface and vulnerabilities'] },
  { path: '/india/rbi-cybersecurity-guidelines-soc-compliance', title: 'RBI Cybersecurity Guidelines 2025-26: SOC Compliance', topics: ['RBI cyber framework', 'PCI DSS and ISO 27001', 'Breach notification'] },
  { path: '/saudi-arabia/soc-as-a-service-providers', title: 'Top 10 SOC as a Service Companies in Saudi Arabia 2026', topics: ['Gulf regulation'] },
  { path: '/cybersecurity/siem-mssp-mdr', title: 'SIEM vs MSSP vs MDR: Differences & How to Choose', topics: ['SIEM selection', 'Detection engineering', 'SOAR and automation'] },
  { path: '/cloud-security', title: 'Cloud Security - Eventus Security', topics: ['Cloud security posture', 'Identity and zero trust'] },
];

/** Third-party sites answers cite, with a base weight and how each platform leans towards them. */
const THIRD_PARTY = [
  { domain: 'gartner.com', weight: 9, page: (t) => `reviews/market/managed-detection-and-response-services/${slug(t)}`, title: (t) => `${t}: managed detection and response reviews` },
  { domain: 'reddit.com', weight: 8, page: (t) => `r/cybersecurity/comments/${slug(t).replace(/-/g, '_')}_which_provider`, title: (t) => `${t}: which provider? (r/cybersecurity)` },
  { domain: 'peerspot.com', weight: 7, page: (t) => `categories/managed-security-services/${slug(t)}`, title: (t) => `${t}: managed security services compared` },
  { domain: 'csoonline.com', weight: 6, page: (t) => `article/${slug(t)}-buyers-guide`, title: (t) => `${t}: a guide for buyers` },
  { domain: 'cert-in.org.in', weight: 6, page: () => 'directions/cyber-incident-reporting', title: () => 'Directions on reporting cyber incidents' },
  { domain: 'rbi.org.in', weight: 5, page: () => 'notifications/cyber-security-framework-in-banks', title: () => 'Cyber security framework in banks' },
  { domain: 'youtube.com', weight: 4, page: (t) => `watch/${slug(t)}-explained`, title: (t) => `${t}, explained (video)` },
  { domain: 'quora.com', weight: 3, page: (t) => `What-should-a-bank-ask-about-${slug(t)}`, title: (t) => `${t}: what should a bank ask?` },
  { domain: 'darkreading.com', weight: 3, page: () => 'cybersecurity-operations/the-managed-soc-market', title: () => 'The managed SOC market in 2026' },
  { domain: 'wikipedia.org', weight: 3, page: () => 'wiki/Security_operations_center', title: () => 'Security operations center' },
  { domain: 'techtarget.com', weight: 3, page: (t) => `searchsecurity/definition/${slug(t)}`, title: (t) => `${t}, explained` },
  { domain: 'g2.com', weight: 3, page: (t) => `categories/managed-detection-and-response/${slug(t)}`, title: (t) => `${t}: user reviews` },
  { domain: 'trustradius.com', weight: 2, page: (t) => `managed-security-services/${slug(t)}`, title: (t) => `${t}: reviews and ratings` },
  { domain: 'nist.gov', weight: 2, page: () => 'cyberframework', title: () => 'Cybersecurity Framework' },
  { domain: 'clutch.co', weight: 2, page: (t) => `it-services/cybersecurity/${slug(t)}`, title: (t) => `${t}: top firms` },
  { domain: 'linkedin.com', weight: 2, page: (t) => `pulse/choosing-a-provider-${slug(t)}`, title: (t) => `Choosing a provider: ${t}` },
  { domain: 'medium.com', weight: 2, page: (t) => `@secops/${slug(t)}-lessons`, title: (t) => `What we learned about ${t}` },
  { domain: 'securityweek.com', weight: 2, page: (t) => `${slug(t)}-what-buyers-ask`, title: (t) => `${t}: what buyers ask` },
  { domain: 'mitre.org', weight: 1, page: () => 'attack/matrices/enterprise', title: () => 'ATT&CK matrix for enterprise' },
  { domain: 'sama.gov.sa', weight: 1, page: () => 'en-US/RulesInstructions/cyber-security-framework', title: () => 'Cyber security framework' },
];
const PLATFORM_TILT = {
  chatgpt_web: { 'reddit.com': 1.6, 'gartner.com': 1.3, 'quora.com': 1.5 },
  gemini_web: { 'youtube.com': 2.2, 'wikipedia.org': 1.8, 'csoonline.com': 0.7 },
  google_ai_mode: { 'csoonline.com': 1.5, 'techtarget.com': 1.4, 'peerspot.com': 1.3 },
  google_ai_overview: { 'rbi.org.in': 1.6, 'cert-in.org.in': 1.5, 'reddit.com': 1.3 },
};

/** A competitor page for a topic: their pricing page, or a page of their site about the topic. */
function competitorPage(competitor, topic) {
  const path = topic === 'SOC pricing' ? 'pricing' : `services/${slug(topic)}`;
  return { url: `${competitor.domain}/${path}`, title: `${competitor.name}: ${topic}` };
}

/** Every page any answer can cite, by URL, with its owner. Filled as answers are drawn. */
const PAGES = new Map();
function register(url, page) {
  if (!PAGES.has(url)) PAGES.set(url, { url, domain: url.split('/')[0], path: url.slice(url.indexOf('/')) || '/', ...page });
  return url;
}
OWN_PAGES.forEach((page) => register(`${OWN_DOMAIN}${page.path}`, { owner: 'own', brand: OWN, title: page.title }));
export const pageOf = (url) => PAGES.get(url);

const ownPagesFor = (topic) => {
  const pages = OWN_PAGES.filter((page) => page.topics.includes(topic));
  return pages.length > 0 ? pages : OWN_PAGES.slice(0, 1);
};

function weightedPick(items, weightOf, random) {
  const total = items.reduce((sum, item) => sum + weightOf(item), 0);
  let left = random() * total;
  for (const item of items) {
    left -= weightOf(item);
    if (left <= 0) return item;
  }
  return items[items.length - 1];
}

// -------------------------------------------------------------------------------------------------
// Answers: one per observation of the fixture, with the pages it cites

/**
 * The answers of one prompt in one period. The current period is the fixture's observations; the previous one has
 * the same runs and replicates, with "named" and "cited" redrawn to the fixture's previous counts.
 */
function draw(prompt, period) {
  const observations = observationsOf(prompt);
  const ownChoices = ownPagesFor(prompt.topic);
  // Each prompt leans towards one of its own pages, as a real prompt keeps citing the same page
  const preferred = ownChoices[Math.floor(rng(`own|${prompt.id}`)() * Math.min(2, ownChoices.length))];
  const flagsFor = (code, field) => {
    const counts = prompt.engines[code];
    const n = observations.filter((observation) => observation.engine.code === code).length;
    const k = Math.min(n, counts[field] ?? 0);
    return shuffled([...Array.from({ length: k }, () => true), ...Array.from({ length: n - k }, () => false)], rng(`${prompt.id}|${code}|${field}`));
  };
  const previousFlags = {};
  const seen = {};
  return observations.map((observation) => {
    const code = observation.engine.code;
    const counts = prompt.engines[code];
    const random = rng(`${prompt.id}|${period}|${code}|${observation.run}|${observation.replicate}`);
    let { mentioned, cited } = observation;
    if (period === 'previous') {
      previousFlags[code] ??= { mentioned: flagsFor(code, 'prevMention'), cited: flagsFor(code, 'prevCitation') };
      seen[code] = (seen[code] ?? -1) + 1;
      mentioned = previousFlags[code].mentioned[seen[code]];
      cited = previousFlags[code].cited[seen[code]];
    }
    const own = [];
    if (cited) {
      const first = random() < 0.7 ? preferred : ownChoices[Math.floor(random() * ownChoices.length)];
      own.push(`${OWN_DOMAIN}${first.path}`);
      const second = ownChoices[Math.floor(random() * ownChoices.length)];
      if (random() < 0.18 && second !== first) own.push(`${OWN_DOMAIN}${second.path}`);
    }
    // A competitor is named in about as many answers as the fixture counts, and cited in most of those
    const rivals = TRACKED.map((competitor, index) => {
      const rate = counts.n > 0 ? (counts.competitors?.[index] ?? 0) / counts.n : 0;
      const named = random() < rate * (period === 'previous' ? 0.94 + random() * 0.12 : 1);
      const linked = named && random() < 0.64;
      const page = competitorPage(competitor, prompt.topic);
      return { id: competitor.id, mentioned: named, cited: linked, url: linked ? register(page.url, { owner: 'competitor', brand: competitor.name, title: page.title }) : null };
    });
    const pool = [...THIRD_PARTY];
    const third = [];
    for (let i = 0, count = 2 + Math.floor(random() * 3); i < count; i += 1) {
      const site = weightedPick(pool, (entry) => entry.weight * (PLATFORM_TILT[code]?.[entry.domain] ?? 1), random);
      pool.splice(pool.indexOf(site), 1);
      third.push(register(`${site.domain}/${site.page(prompt.topic)}`, { owner: 'third', brand: site.domain, title: site.title(prompt.topic) }));
    }
    return {
      promptId: prompt.id,
      topic: prompt.topic,
      code,
      run: observation.run,
      day: (period === 'previous' ? PREVIOUS_DAYS : RUN_DAYS)[Math.max(0, observation.run)],
      mentioned,
      cited: own.length > 0,
      own,
      rivals,
      third,
      urls: [...own, ...rivals.filter((rival) => rival.cited).map((rival) => rival.url), ...third],
    };
  });
}

const cache = new Map();
function answersOf(prompt) {
  if (!cache.has(prompt.id)) cache.set(prompt.id, { current: draw(prompt, 'current'), previous: draw(prompt, 'previous') });
  return cache.get(prompt.id);
}

// -------------------------------------------------------------------------------------------------
// Scope

/** The prompts of the page: core, non-branded prompts of the group, as on the Overview. */
export const promptsInScope = (scope) => promptsIn({ branded: 'exclude', group: scope.group });

/**
 * The answers in scope. The current window is the last `runs` runs; the previous one is the same number of runs
 * before them, which for four runs is the previous period.
 */
export function answersIn(scope, period = 'current') {
  const codes = new Set(platformsIn(scope));
  const runs = scope.runs;
  const out = [];
  promptsInScope(scope).forEach((prompt) => {
    const { current, previous } = answersOf(prompt);
    const source = period === 'previous' && runs === 4 ? previous : current;
    const [from, to] = period === 'current' || runs === 4 ? [4 - runs, 4] : [4 - 2 * runs, 4 - runs];
    source.forEach((answer) => {
      if (codes.has(answer.code) && answer.run >= from && answer.run < to) out.push(answer);
    });
  });
  return out;
}

// -------------------------------------------------------------------------------------------------
// Headline measures

/** Rates per platform, then their equal-weight average. The pooled counts are for the tooltip and the change test. */
function rates(answers, codes) {
  const perCode = codes.map((code) => {
    const mine = answers.filter((answer) => answer.code === code);
    const prompts = new Set(mine.map((answer) => answer.promptId));
    const covered = new Set(mine.filter((answer) => answer.cited).map((answer) => answer.promptId));
    return { code, n: mine.length, k: mine.filter((answer) => answer.cited).length, prompts: prompts.size, covered: covered.size };
  });
  const frequency = equalWeightAverage(perCode.map((entry) => (entry.n > 0 ? entry.k / entry.n : null)));
  const coverage = equalWeightAverage(perCode.map((entry) => (entry.prompts > 0 ? entry.covered / entry.prompts : null)));
  const sum = (field) => perCode.reduce((total, entry) => total + entry[field], 0);
  return { perCode, frequency, coverage, answers: { k: sum('k'), n: sum('n') }, prompts: { k: sum('covered'), n: sum('prompts') } };
}

function counts(answers) {
  const ownUrls = new Set();
  const domains = new Set();
  let citations = 0;
  answers.forEach((answer) => {
    citations += answer.own.length;
    answer.own.forEach((url) => ownUrls.add(url));
    answer.urls.forEach((url) => domains.add(url.split('/')[0]));
  });
  return { citations, urls: ownUrls.size, domains: domains.size };
}

function change(current, previous) {
  if (current.value === null || previous.value === null) return null;
  return { value: current.value - previous.value, detectable: isDetectableChange(current.pooled, previous.pooled) };
}

/** The six measures of the strip, each with its previous value. */
export function headline(scope) {
  const codes = platformsIn(scope);
  const now = answersIn(scope);
  const before = answersIn(scope, 'previous');
  const a = rates(now, codes);
  const b = rates(before, codes);
  const c = counts(now);
  const d = counts(before);
  const rate = (current, previous, field) => {
    const cell = { value: current[field].value, used: current[field].used, pooled: field === 'frequency' ? current.answers : current.prompts };
    return { ...cell, change: change(cell, { value: previous[field].value, pooled: field === 'frequency' ? previous.answers : previous.prompts }) };
  };
  return {
    answers: now.length,
    prompts: new Set(now.map((answer) => answer.promptId)).size,
    citations: { value: c.citations, previous: d.citations },
    frequency: rate(a, b, 'frequency'),
    coverage: rate(a, b, 'coverage'),
    urls: { value: c.urls, previous: d.urls },
    domains: { value: c.domains, previous: d.domains },
    perCode: a.perCode,
  };
}

// -------------------------------------------------------------------------------------------------
// Cited pages

/** One row per URL cited in scope, with what the table and the page drawer show. */
export function pageRows(scope) {
  const now = answersIn(scope);
  const before = answersIn(scope, 'previous');
  const trendNow = answersIn({ ...scope, runs: 4 });
  const trendBefore = answersIn({ ...scope, runs: 4 }, 'previous');
  const rows = new Map();
  const rowOf = (url) => {
    if (!rows.has(url)) rows.set(url, { ...pageOf(url), id: url, citations: 0, previous: 0, prompts: new Map(), engines: {}, trend: Array(8).fill(0), lastRun: -1, topics: new Set() });
    return rows.get(url);
  };
  now.forEach((answer) => {
    answer.urls.forEach((url) => {
      const row = rowOf(url);
      row.citations += 1;
      row.engines[answer.code] = (row.engines[answer.code] ?? 0) + 1;
      row.prompts.set(answer.promptId, (row.prompts.get(answer.promptId) ?? 0) + 1);
      row.topics.add(answer.topic);
      row.lastRun = Math.max(row.lastRun, answer.run);
    });
  });
  before.forEach((answer) => answer.urls.forEach((url) => rows.has(url) && (rows.get(url).previous += 1)));
  // The trend is always the last eight weekly runs, so it reads the same whatever the Runs choice
  trendBefore.forEach((answer) => answer.urls.forEach((url) => rows.has(url) && (rows.get(url).trend[answer.run] += 1)));
  trendNow.forEach((answer) => answer.urls.forEach((url) => rows.has(url) && (rows.get(url).trend[4 + answer.run] += 1)));
  return [...rows.values()].map((row) => ({ ...row, lastCited: row.lastRun >= 0 ? RUN_DAYS[row.lastRun] : null, promptCount: row.prompts.size }));
}

/** The detail of one page: per prompt and platform, how many answers cite it, and what is cited beside it. */
export function pageDetail(url, scope) {
  const now = answersIn(scope);
  const prompts = new Map(promptsInScope(scope).map((prompt) => [prompt.id, prompt]));
  const byPrompt = new Map();
  const alongside = new Map();
  let citations = 0;
  now.forEach((answer) => {
    const entry = byPrompt.get(answer.promptId) ?? { prompt: prompts.get(answer.promptId), engines: {}, cited: 0, answers: 0, lastRun: -1 };
    const cell = (entry.engines[answer.code] ??= { k: 0, n: 0 });
    cell.n += 1;
    entry.answers += 1;
    if (answer.urls.includes(url)) {
      cell.k += 1;
      entry.cited += 1;
      entry.lastRun = Math.max(entry.lastRun, answer.run);
      citations += 1;
      answer.urls.forEach((other) => {
        if (other === url) return;
        const domain = other.split('/')[0];
        const item = alongside.get(domain) ?? { domain, owner: pageOf(other).owner, brand: pageOf(other).brand, count: 0 };
        item.count += 1;
        alongside.set(domain, item);
      });
    }
    byPrompt.set(answer.promptId, entry);
  });
  const rows = [...byPrompt.values()].filter((entry) => entry.cited > 0).sort((a, b) => b.cited - a.cited || a.prompt.text.localeCompare(b.prompt.text));
  return { page: pageOf(url), citations, prompts: rows, alongside: [...alongside.values()].sort((a, b) => b.count - a.count).slice(0, 8) };
}

// -------------------------------------------------------------------------------------------------
// Gap analysis

/** A brand's state on a prompt: cited in some answers, only named, not named, or no answers. */
function stateOf(cell) {
  if (cell.n === 0) return 'none';
  if (cell.k > 0) return 'cited';
  if (cell.m > 0) return 'mentioned';
  return 'not';
}

const blank = () => ({ k: 0, m: 0, n: 0 });
function tally(cell, cited, mentioned) {
  cell.n += 1;
  if (cited) cell.k += 1;
  if (mentioned) cell.m += 1;
}

/** A brand on a prompt over the platforms in scope: the summed counts, and on how many platforms it is cited. */
function summarize(codes, cellOf) {
  const perCode = Object.fromEntries(codes.map((code) => [code, { ...cellOf(code) }]));
  Object.values(perCode).forEach((cell) => (cell.state = stateOf(cell)));
  const live = Object.values(perCode).filter((cell) => cell.n > 0);
  const total = live.reduce((sum, cell) => ({ k: sum.k + cell.k, m: sum.m + cell.m, n: sum.n + cell.n }), blank());
  return { ...total, state: stateOf(total), platforms: live.length, citedOn: live.filter((cell) => cell.k > 0).length, perCode };
}

/**
 * One row per prompt in scope: your state, the state of each selected competitor, and the gap. The gap is decided per
 * platform, as Prompt coverage is: the prompt is lost on a platform when a selected competitor is cited there and you
 * are not. Pooling the platforms would hide a prompt cited once on Gemini but lost on the other three.
 */
export function gapRows(scope) {
  const codes = platformsIn(scope);
  const now = answersIn(scope);
  const rows = new Map(
    promptsInScope(scope).map((prompt) => [prompt.id, { prompt, perCode: Object.fromEntries(codes.map((code) => [code, { you: blank(), rivals: Object.fromEntries(scope.competitors.map((id) => [id, blank()])) }])) }]),
  );
  now.forEach((answer) => {
    const cell = rows.get(answer.promptId).perCode[answer.code];
    tally(cell.you, answer.cited, answer.mentioned);
    answer.rivals.forEach((rival) => cell.rivals[rival.id] && tally(cell.rivals[rival.id], rival.cited, rival.mentioned));
  });
  return [...rows.values()]
    .map(({ prompt, perCode }) => {
      const you = summarize(codes, (code) => perCode[code].you);
      const rivals = Object.fromEntries(scope.competitors.map((id) => [id, summarize(codes, (code) => perCode[code].rivals[id])]));
      const lostOn = codes.filter((code) => perCode[code].you.n > 0 && perCode[code].you.k === 0 && Object.values(perCode[code].rivals).some((cell) => cell.k > 0));
      const lostTo = scope.competitors.filter((id) => lostOn.some((code) => perCode[code].rivals[id].k > 0));
      const rivalAnswers = Object.values(rivals).reduce((sum, cell) => sum + cell.k, 0);
      return { id: prompt.id, prompt, you, rivals, lostOn, lostTo, gap: lostOn.length, rivalAnswers };
    })
    .filter((row) => row.you.n > 0);
}

/** The detail of one prompt for the gap drawer: per platform states, the pages competitors are cited with, and leads. */
export function promptDetail(promptId, scope) {
  const now = answersIn(scope).filter((answer) => answer.promptId === promptId);
  const prompt = promptsInScope(scope).find((entry) => entry.id === promptId);
  const codes = platformsIn(scope);
  const empty = () => ({ k: 0, m: 0, n: 0 });
  const perCode = Object.fromEntries(codes.map((code) => [code, { you: empty(), rivals: Object.fromEntries(scope.competitors.map((id) => [id, empty()])) }]));
  const rivalPages = new Map();
  const thirdPages = new Map();
  const ownHere = new Map();
  now.forEach((answer) => {
    answer.own.forEach((url) => ownHere.set(url, (ownHere.get(url) ?? 0) + 1));
    const cell = perCode[answer.code];
    cell.you.n += 1;
    if (answer.cited) cell.you.k += 1;
    if (answer.mentioned) cell.you.m += 1;
    answer.rivals.forEach((rival) => {
      const target = cell.rivals[rival.id];
      if (!target) return;
      target.n += 1;
      if (rival.cited) {
        target.k += 1;
        const entry = rivalPages.get(rival.url) ?? { url: rival.url, brand: trackedOf(rival.id).name, id: rival.id, count: 0, codes: new Set() };
        entry.count += 1;
        entry.codes.add(answer.code);
        rivalPages.set(rival.url, entry);
      }
      if (rival.mentioned) target.m += 1;
    });
    answer.third.forEach((url) => {
      const entry = thirdPages.get(url) ?? { url, count: 0, codes: new Set() };
      entry.count += 1;
      entry.codes.add(answer.code);
      thirdPages.set(url, entry);
    });
  });
  Object.values(perCode).forEach((cell) => {
    cell.you.state = stateOf(cell.you);
    Object.values(cell.rivals).forEach((rival) => (rival.state = stateOf(rival)));
  });
  // Your closest page: the own page cited most for other prompts of the same topic, the one to improve first
  const closest = new Map();
  answersIn(scope).forEach((answer) => {
    if (answer.topic !== prompt.topic || answer.promptId === promptId) return;
    answer.own.forEach((url) => closest.set(url, (closest.get(url) ?? 0) + 1));
  });
  return {
    prompt,
    answers: now.length,
    perCode,
    rivalPages: [...rivalPages.values()].sort((a, b) => b.count - a.count),
    thirdPages: [...thirdPages.values()].sort((a, b) => b.count - a.count).slice(0, 5),
    ownHere: [...ownHere.entries()].map(([url, count]) => ({ url, count })).sort((a, b) => b.count - a.count),
    closest: [...closest.entries()].map(([url, count]) => ({ url, count })).sort((a, b) => b.count - a.count).slice(0, 3),
  };
}
