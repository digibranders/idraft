/**
 * The content outline of one page: what the Outline tab of the page drawer shows (il-outline.js). The head of the page
 * (title, description, canonical, robots), the headings in order, the language versions, the sharing tags, the structured
 * data and the size of the content. The real app reads all of it on demand from the stored HTML of the latest crawl, so
 * it costs no provider spend and is only as old as that crawl.
 *
 * Here it is sample data, made from the page itself and from the Issues checks (`isMarked`): a page the Issues page lists
 * for a missing description has none here, so the two screens never disagree. The same page always gives the same outline.
 */
import { TITLE_MAX, TITLE_MIN, isMarked } from './issues-data.js';

export const DESCRIPTION_MIN = 70;
export const DESCRIPTION_MAX = 160;
const HOST = 'eventussecurity.com';

/** A stable number from 0 to 999 for a text (the same hash as the Issues checks use). */
function bucket(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return (hash >>> 0) % 1000;
}

function kindOf(page) {
  if (page.path === '/') return 'home';
  if (page.path === '/blog') return 'hub';
  if (page.path.startsWith('/blog/') || page.path.startsWith('/resources/') || page.path.startsWith('/compare/') || page.path.startsWith('/webinars/')) return 'article';
  if (page.path.startsWith('/industries/')) return 'industry';
  if (page.path.startsWith('/services/') || page.path === '/pricing') return 'service';
  // A top-level address with a long slug is an article ("/managed-soc-prevents-ransomware-attacks-in-hospitals"); a short one
  // that names an offer is a service page
  const slug = page.path.split('/').filter(Boolean);
  if (slug.length === 1 && slug[0].split('-').length >= 5) return 'article';
  if (slug.length === 1 && /soc|security|platform|connectors|service|intelligence|siem|mdr/.test(slug[0])) return 'service';
  return 'page';
}

// Each section is a heading and the sub-headings under it. A page keeps most of its kind's sections, in this order.
const SECTIONS = {
  service: [
    ['What is {t}?', []],
    ['How it works', ['Discovery and scoping', 'Integration with your tools', 'Monitoring and response']],
    ['What is included', ['Alert triage', 'Threat hunting', 'Monthly reporting']],
    ['Who it is for', []],
    ['Pricing and plans', []],
    ['Why Eventus Security', ['Analysts on shift around the clock', 'Response in minutes, not hours']],
    ['Frequently asked questions', ['How long does onboarding take?', 'Do you replace our in-house team?', 'What does it cost?', 'Which tools do you work with?']],
    ['Talk to an expert', []],
  ],
  article: [
    ['Key takeaways', []],
    ['What is {t}?', []],
    ['Why it matters', ['The cost of getting it wrong', 'What auditors expect']],
    ['How it works', ['Step 1: scope', 'Step 2: collect', 'Step 3: act']],
    ['Common mistakes', ['Treating it as a one-off', 'Skipping the owner']],
    ['A checklist you can use', []],
    ['Examples', ['A bank', 'A hospital']],
    ['Conclusion', []],
  ],
  industry: [
    ['Threats facing {t}', ['Ransomware', 'Phishing', 'Insider misuse']],
    ['Rules you must meet', []],
    ['How Eventus Security helps', ['Detection tuned to your sector', 'Evidence for your auditor']],
    ['A customer story', []],
    ['Talk to an expert', []],
  ],
  home: [
    ['Our services', ['SOC as a service', 'Managed detection and response', 'Vulnerability assessment', 'Incident response']],
    ['Industries we protect', []],
    ['How we work', ['Onboard in days', 'Watch around the clock', 'Report in plain words']],
    ['Results', []],
    ['Latest from the blog', []],
  ],
  hub: [
    ['Latest articles', []],
    ['Topics', ['Security operations', 'Compliance', 'Cloud']],
  ],
  page: [
    ['Overview', []],
    ['Details', []],
    ['Get in touch', []],
  ],
};

const topicOf = (title) => title.replace(/^(what is|the)\s+/i, '').replace(/\?$/, '').replace(/\s*[|:].*$/, '');
const h1Of = (page, kind) => (kind === 'home' ? 'Managed security that never sleeps' : page.title.replace(/\s*\|.*$/, '').replace(/^(Case study|Webinar):\s*/, ''));

function headingsOf(page, kind) {
  const seed = bucket(`outline:${page.path}`);
  const topic = topicOf(page.title);
  const list = [];
  if (!isMarked('h1-missing', page)) list.push({ level: 1, text: h1Of(page, kind) });
  // A page that jumps from H1 straight to an H3 is a real and common slip
  const skips = !isMarked('h1-missing', page) && seed % 9 === 0 && kind !== 'hub';
  if (skips) list.push({ level: 3, text: 'Trusted by security teams' });
  SECTIONS[kind].forEach(([text, subs], index) => {
    // Most pages keep every section; some drop one, so no two pages have the same outline
    if (index > 1 && (seed + index * 7) % 11 === 0) return;
    // "What is {topic}?" reads wrongly when the title is a whole sentence
    list.push({ level: 2, text: text.includes('{t}') && topic.length > 32 ? 'The short version' : text.replace('{t}', topic) });
    subs.forEach((sub, at) => {
      if ((seed + at) % 5 !== 0 || subs.length < 3) list.push({ level: 3, text: sub });
    });
  });
  if (isMarked('h1-multiple', page) && !isMarked('h1-missing', page)) list.push({ level: 1, text: 'Talk to our team' });
  return list;
}

/** What is wrong with the headings, as the Issues checks would say it. */
function headingFlags(headings) {
  const flags = [];
  const h1 = headings.filter((heading) => heading.level === 1).length;
  if (h1 === 0) flags.push({ key: 'h1-missing', tone: 'warning', text: 'The page has no H1, so nothing names its topic.', check: 'h1-missing', tab: 'on-page' });
  if (h1 > 1) flags.push({ key: 'h1-multiple', tone: 'notice', text: `The page has ${h1} H1 headings. Keep one and make the others H2.`, check: 'h1-multiple', tab: 'on-page' });
  const at = headings.findIndex((heading, index) => index > 0 && heading.level - headings[index - 1].level > 1);
  if (at > 0) flags.push({ key: 'skipped', tone: 'notice', text: `"${headings[at].text}" is an H${headings[at].level} straight after an H${headings[at - 1].level}. Do not skip a level.`, check: null, tab: null });
  return flags;
}

function descriptionOf(page, kind, longTopic) {
  if (isMarked('description-missing', page)) return null;
  // A long title would make every sentence built on it too long
  const topic = longTopic.length > 38 ? longTopic.slice(0, 38).replace(/\s+\S*$/, '') : longTopic;
  if (isMarked('description-duplicate', page)) return 'Eventus Security runs your security operations around the clock: monitoring, detection and response, with plain reports your team can act on.';
  const base = {
    service: `${topic} from Eventus Security: analysts on shift around the clock, clear reports and one fixed monthly price. See what is included.`,
    article: `${topic}: what it means, why it matters and the steps to get it right, with examples from teams that have done it.`,
    industry: `${topic} face targeted attacks and strict rules. See how Eventus Security watches, detects and responds for your sector.`,
    home: 'Eventus Security runs your security operations: 24/7 monitoring, detection and response, and plain reports your team can act on.',
    hub: 'Guides, checklists and threat reports from the analysts at Eventus Security.',
    page: `${topic} at Eventus Security.`,
  }[kind];
  // About one page in nine has a description that is too long, a common slip
  return bucket(`description:${page.path}`) % 9 === 0 ? `${base} Read the guide and compare the options.` : base;
}

/** The canonical a page names: another address when the crawl says so (reason `canonical`), otherwise the page itself. */
function canonicalOf(page, ownUrl) {
  if (page.canonical && page.canonical !== ownUrl) return { href: page.canonical, self: false };
  return page.reason === 'canonical' ? { href: 'another address', self: false } : { href: ownUrl, self: true };
}

const lengthState =(length, min, max) => (length === 0 ? 'missing' : length < min ? 'short' : length > max ? 'long' : 'ok');

function languagesOf(page) {
  const wanted = page.tags.includes('India') || page.id === 'home' || isMarked('hreflang', page);
  const url = `https://${HOST}${page.path === '/' ? '' : page.path}`;
  if (!wanted) return { htmlLang: 'en', pairs: [], xDefault: false };
  const bad = isMarked('hreflang', page);
  return {
    htmlLang: 'en',
    xDefault: true,
    pairs: [
      { code: 'en', href: url, self: true, valid: true },
      { code: bad ? 'en-UK' : 'en-IN', href: `https://${HOST}/in${page.path === '/' ? '' : page.path}`, self: false, valid: !bad, fix: bad ? 'en-GB is the code for the United Kingdom' : null },
      { code: 'x-default', href: url, self: true, valid: true },
    ],
  };
}

function schemaOf(page, kind) {
  const blocks = { home: ['Organization', 'WebSite'], service: ['Service', 'BreadcrumbList'], article: ['Article', 'BreadcrumbList'], industry: ['Service', 'BreadcrumbList'], hub: ['CollectionPage'], page: ['WebPage'] }[kind].map((type) => ({ type, ok: true, note: null }));
  if (kind === 'service' && bucket(`faq:${page.path}`) % 3 === 0) blocks.push({ type: 'FAQPage', ok: true, note: null });
  if (isMarked('schema-errors', page)) blocks.push({ type: 'FAQPage', ok: false, note: '"acceptedAnswer" is missing on 2 questions' });
  return blocks;
}

/**
 * The outline of a page, or `{ readable: false, why }` for a page with no content to read (an error or a redirect).
 * `page` is a page of the crawl (il-data.js): path, title, status, redirect, canonical, indexable, reason, tags.
 */
export function outlineOf(page) {
  if (page.status >= 300 && page.status < 400) return { readable: false, why: 'redirect', redirect: page.redirect ?? null };
  if (page.status !== 200) return { readable: false, why: 'error', status: page.status };
  const kind = kindOf(page);
  const topic = topicOf(page.title);
  const seed = bucket(`outline:${page.path}`);
  const headings = headingsOf(page, kind);
  const description = descriptionOf(page, kind, topic);
  const titleChars = page.title.trim().length;
  const ownUrl = `https://${HOST}${page.path === '/' ? '' : page.path}`;
  const thin = isMarked('thin-content', page);
  const words = thin ? 90 + (seed % 140) : { article: 900 + (seed % 1700), service: 700 + (seed % 900), industry: 600 + (seed % 700), home: 520 + (seed % 200), hub: 300 + (seed % 200), page: 400 + (seed % 500) }[kind];
  const images = 3 + (seed % 12);
  const social = isMarked('social-tags', page)
    ? { og: { title: null, description: null, image: null, type: null }, twitterCard: null }
    : { og: { title: h1Of(page, kind), description, image: `/og/${page.path.split('/').filter(Boolean).pop() ?? 'home'}.png`, type: kind === 'article' ? 'article' : 'website' }, twitterCard: 'summary_large_image' };
  return {
    readable: true,
    kind,
    url: ownUrl,
    title: { text: page.title, chars: titleChars, state: lengthState(titleChars, TITLE_MIN, TITLE_MAX) },
    description: { text: description, chars: description?.length ?? 0, state: lengthState(description?.length ?? 0, DESCRIPTION_MIN, DESCRIPTION_MAX), duplicate: description !== null && isMarked('description-duplicate', page) },
    canonical: canonicalOf(page, ownUrl),
    robots: /^noindex/.test(page.reason ?? '') ? 'noindex, follow' : 'index, follow',
    headings,
    headingFlags: headingFlags(headings),
    languages: languagesOf(page),
    social,
    schema: schemaOf(page, kind),
    content: { words, thin, readMinutes: Math.max(1, Math.round(words / 230)), images, imagesNoAlt: isMarked('image-alt', page) ? Math.min(images, 1 + (seed % 5)) : 0 },
  };
}
