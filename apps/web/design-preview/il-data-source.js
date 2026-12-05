/* global window, URLSearchParams */
/**
 * Internal links mock: where its data comes from. By default the production graph of eventussecurity.com
 * (`il-data-prod.js`, see `prodSet` below). `?data=nov17` gives the older real crawl (`il-data-real.js`, built by
 * tools/build-il-data-real.mjs from a DataForSEO crawl) with the tiers production has (`il-tiers-real.js`, built by
 * tools/build-il-tiers-real.mjs). `?data=sample` gives the illustrative set of `il-data.js`, which also shows crawl
 * history, rank, citations and mentions (a real set has one crawl and no rank data).
 */
import * as sample from './il-data.js';

const useSample = new URLSearchParams(window.location.search).get('data') === 'sample';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');

async function realSet() {
  const [{ REAL }, { REAL_TIERS }] = await Promise.all([import('./il-data-real.js'), import('./il-tiers-real.js')]);
  // The tiers production has (the SEO team's import), as manual tiers. A redirect shares its path with the page it
  // leads to and has no tier of its own.
  const pages = REAL.pages.map((page) => {
    const position = page.status === 200 && !page.redirect ? REAL_TIERS[page.path] : undefined;
    return position && REAL.tiers[position - 1] ? { ...page, manualTier: REAL.tiers[position - 1].id, setBy: 'the tier import', setOn: '25 Nov' } : page;
  });
  const day = new Date(REAL.crawledOn);
  const short = `${day.getDate()} ${MONTHS[day.getMonth()]}`;
  const rank = { content: 0, auto_generated: 1 };
  const links = REAL.links
    .map(([from, to, anchor, placement, rel], index) => ({ id: `l${index + 1}`, from, to, anchor, placement, rel, since: 1, lastSeen: 1 }))
    // Links out of a page count once per target by placement order (content, auto-generated, template)
    .sort((a, b) => (rank[a.placement] ?? 2) - (rank[b.placement] ?? 2));
  return {
    HOST: REAL.host,
    tiers: REAL.tiers,
    pages,
    rules: [],
    tagNames: [],
    links,
    crawls: [
      { id: 'c1', n: 1, when: `${short} ${day.getFullYear()}, ${pad(day.getHours())}:${pad(day.getMinutes())}`, short, trigger: 'Manual', state: 'ready', pages: REAL.crawl.pages, cost: REAL.crawl.cost },
    ],
    crawlSettings: sample.crawlSettings,
    keywords: [],
    citations: [],
    mentions: [],
  };
}

/**
 * The live production graph of Eventus Security (il-data-prod.js, read from the API on 2026-11-30): 387 live pages and
 * 2,514 editorial links, the numbers the real tab shows. The mock's other tabs get the same pages. Menu and footer
 * links are not in the graph, only how many pages carry each one, so they are made up to match that count: a page
 * linked sitewide gets a header link from that many other pages.
 */
async function prodSet() {
  const [{ PROD_GRAPH }, { REAL }] = await Promise.all([import('./il-data-prod.js'), import('./il-data-real.js')]);
  // The home page keeps the id `home`: the Journey and the rest of the mock open on it
  const ids = PROD_GRAPH.nodes.map(([urlId, path]) => (path === '/' ? 'home' : `u${urlId}`));
  const pages = PROD_GRAPH.nodes.map(([, path, title, position], index) => ({
    id: ids[index],
    path,
    title,
    manualTier: position > 0 ? REAL.tiers[position - 1].id : null,
    status: 200,
    indexable: true,
    reason: '',
    inSitemap: false,
    tags: [],
    clicks: 0,
    impressions: 0,
    setBy: position > 0 ? 'the tier import' : null,
    setOn: position > 0 ? '25 Nov' : null,
    since: 1,
  }));
  // Search Console is connected for Eventus, so the app suggests tiers for busy pages nobody has tiered. The crawl graph
  // carries no clicks, so three of the untiered pages get sample ones, which is what makes "Suggested tiers" show.
  const SAMPLE_CLICKS = {
    '/press-releases/eventus-security-introduces-redarc-ctem-platform-to-help-enterprises-identify-and-prioritise-cyber-exposures': 212,
    '/tag/incident-response-companies': 96,
    '/tag/managed-soc-provider': 71,
  };
  pages.forEach((page) => {
    if (page.path in SAMPLE_CLICKS) page.clicks = SAMPLE_CLICKS[page.path];
  });
  const content = PROD_GRAPH.edges.map(([from, to]) => ({ from: ids[from], to: ids[to], anchor: '', placement: 'content' }));
  const template = PROD_GRAPH.nodes.flatMap(([, , , , sitewide], index) => {
    const sources = ids.filter((_, other) => other !== index).slice(0, sitewide);
    return sources.map((from) => ({ from, to: ids[index], anchor: '', placement: 'header' }));
  });
  const links = [...content, ...template].map((link, index) => ({ id: `l${index + 1}`, ...link, rel: 'follow', since: 1, lastSeen: 1 }));
  return {
    HOST: REAL.host,
    tiers: REAL.tiers,
    pages,
    rules: [],
    tagNames: [],
    links,
    crawls: [{ id: 'c1', n: 1, when: '24 Nov 2026', short: '24 Nov', trigger: 'Manual', state: 'ready', pages: 413, cost: 0.3 }],
    crawlSettings: sample.crawlSettings,
    keywords: [],
    citations: [],
    mentions: [],
  };
}

// `?data=sample` is the illustrative set, `?data=nov17` the older real crawl, anything else the production graph
const dataParam = new URLSearchParams(window.location.search).get('data');
const source = useSample ? sample : dataParam === 'nov17' ? await realSet() : await prodSet();

export const { HOST, tiers, pages, rules, tagNames, links, crawls, crawlSettings, keywords, citations, mentions } = source;
