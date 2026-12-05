/* global URL */
/**
 * The checks of the Issues page (route #/issues): what each one is called, how severe it is, why it matters, how to fix
 * it, and how it is found. This module is pure: `runAudit(site)` takes the crawl as plain data and returns one result
 * per check, so `node design-preview/issues-data.check.mjs` can test it on a small site.
 *
 * `site` is `{ pages, byId(id), outs(id), ins(id, scope), depth }`: the pages of the crawl in view, a lookup, the links
 * out of a page (one per target), the links into a page for a scope ('all' or 'editorial'), and the click depth by id.
 *
 * A check with `find` runs on the crawl. A check with `sample` needs data the stored crawl does not hold (a crawl field
 * that was not kept, or Search Console, Google Analytics, rank checks and AI answers): it marks a fixed share of the
 * live pages so the screen can be reviewed, shows a "Sample data" badge and stays out of every total.
 * A check with `link` lives on another page (Cannibalization) and only points there.
 *
 * Every check says where it is found (`source`, the crawl unless stated). The checks that join two kinds of data are the
 * point of the page: a crawl alone cannot tell which broken page still gets clicks, visits, a rank or a citation.
 */

export const TABS = [
  { id: 'technical', label: 'Technical' },
  { id: 'on-page', label: 'On-page' },
];

export const SEVERITIES = [
  { id: 'error', label: 'Error', many: 'Errors', tone: 'negative', what: 'Breaks a page for visitors or for Google. Fix these first.' },
  { id: 'warning', label: 'Warning', many: 'Warnings', tone: 'warning', what: 'Holds a page back. Fix after the errors.' },
  { id: 'notice', label: 'Notice', many: 'Notices', tone: 'neutral', what: 'Worth a look. Often intended.' },
];
const SEVERITY_ORDER = { error: 0, warning: 1, notice: 2 };

/** Where a check is found. `short` is the cell text; `what` is the tooltip. */
export const SOURCES = [
  { id: 'crawl', label: 'Crawl', what: 'Found by crawling the site, page by page.' },
  { id: 'ranks', label: 'Rank checks', what: 'Found by the daily rank checks of your tracked keywords, joined with the crawl.' },
  { id: 'gsc', label: 'Search Console', what: 'Found in Google Search Console data, joined with the crawl.' },
  { id: 'ga4', label: 'Google Analytics', what: 'Found in Google Analytics data, joined with the crawl.' },
  { id: 'ai', label: 'AI answers', what: 'Found in the pages AI answers cite, joined with the crawl.' },
];

export const TITLE_MAX = 60;
export const TITLE_MIN = 30;
export const PATH_MAX = 115;
export const DEPTH_MAX = 3;

// -------------------------------------------------------------------------------------------------
// Small pieces the checks share

const isLive = (page) => page.status === 200;
const isRedirect = (page) => page.status >= 300 && page.status < 400;
const isBroken = (page) => page.status >= 400;
const many = (count, one, more = `${one}s`) => `${count.toLocaleString('en-US')} ${count === 1 ? one : more}`;
const andMore = (first, rest) => (rest > 0 ? `${first} and ${many(rest, 'more', 'more')}` : first);

/** The page a redirect leads to, or null when the crawl did not keep it. */
const redirectTarget = (site, page) => (page.redirect ? (site.byId(page.redirect) ?? null) : null);

/** The crawled page a canonical address names: the live one when an address has a redirecting variant too. */
function canonicalTarget(site, page) {
  if (!page.canonical) return null;
  let path;
  try {
    path = new URL(page.canonical).pathname;
  } catch {
    return null;
  }
  const clean = path.length > 1 ? path.replace(/\/$/, '') : path;
  const same = site.pages.filter((other) => other.path === clean);
  return same.find(isLive) ?? same[0] ?? null;
}

/** Live pages with at least one link to a page that passes `test`, with the first such target in the detail. */
function linkingTo(site, test, word) {
  return site.pages.filter(isLive).flatMap((page) => {
    const targets = site.outs(page.id).map((link) => site.byId(link.to)).filter((target) => target && test(target));
    if (targets.length === 0) return [];
    const [first] = targets;
    return [{ page, detail: andMore(`Links to ${first.path} (${word(first)})`, targets.length - 1) }];
  });
}

/** A stable number from 0 to 999 for a text, so a sample check marks the same pages on every load. */
function bucket(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return (hash >>> 0) % 1000;
}

/**
 * Whether a sample check marks a page. The Outline tab of the page drawer reads this, so a page the Issues page lists for
 * a missing description shows no description there, and the two never disagree.
 */
export function isMarked(checkId, page) {
  const check = CHECKS.find((candidate) => candidate.id === checkId);
  return Boolean(check?.sample) && bucket(`${checkId}:${page.path}`) < check.sample * 1000;
}

const titleOf = (page) => page.title.trim();

/**
 * Google Search clicks of a page in the last 28 days, as sample data: the stored crawl has no Search Console numbers.
 * Most pages get few clicks and a few get many, as on a real site. A broken page can have clicks too: that is the case
 * the page is built to show.
 */
export const sampleClicks = (page) => Math.round((bucket(`clicks:${page.path}`) / 1000) ** 5 * 1200);

// -------------------------------------------------------------------------------------------------
// The checks

export const CHECKS = [
  // Technical: status
  {
    id: 'status-4xx', tab: 'technical', category: 'Status', severity: 'error', name: 'Pages that return a 4xx error',
    why: 'Visitors and Google get an error instead of the page, and every link to it is wasted.',
    fix: 'Restore the page, redirect its address to the closest live page, or remove the links to it.',
    find: (site) => site.pages.filter((page) => page.status >= 400 && page.status < 500).map((page) => ({ page, detail: `Returns ${page.status}, linked from ${many(site.ins(page.id, 'all').length, 'page')}` })),
  },
  {
    id: 'status-5xx', tab: 'technical', category: 'Status', severity: 'error', name: 'Pages that return a 5xx error',
    why: 'The server failed to answer. Google crawls a site less often when this repeats.',
    fix: 'Check the server logs for these addresses and fix the cause.',
    find: (site) => site.pages.filter((page) => page.status >= 500).map((page) => ({ page, detail: `Returns ${page.status}` })),
  },

  // Technical: pages that earn something and cannot be reached. Each joins the crawl with another kind of data.
  {
    id: 'clicks-page-broken', tab: 'technical', category: 'Pages that earn visits', severity: 'error', source: 'gsc', name: 'Broken or redirected pages with Google clicks', sample: 0.3, among: 'unreachable',
    why: 'People click the result in Google and land on an error or on another page. The clicks stop once Google drops the address.',
    fix: 'Restore the page, or redirect its address to the page that answers the same search.',
  },
  {
    id: 'rank-page-broken', tab: 'technical', category: 'Pages that earn visits', severity: 'error', source: 'ranks', name: 'Broken or redirected pages that rank for a keyword', sample: 0.15, among: 'unreachable',
    why: 'The keyword still ranks with an address that no longer answers with the page, so the rank will be lost.',
    fix: 'Restore the page, or redirect its address to the page you want to rank for the keyword.',
  },
  {
    id: 'visits-page-broken', tab: 'technical', category: 'Pages that earn visits', severity: 'error', source: 'ga4', name: 'Broken or redirected landing pages with visits', sample: 0.2, among: 'unreachable',
    why: 'Visitors from ads, emails, other sites and AI answers arrive on an error or are sent somewhere else.',
    fix: 'Restore the page or redirect it, and correct the link where the visits come from.',
  },
  {
    id: 'cited-page-broken', tab: 'technical', category: 'Pages that earn visits', severity: 'error', source: 'ai', name: 'Broken or redirected pages cited in AI answers', sample: 0.1, among: 'unreachable',
    why: 'An AI answer sends people to an address that no longer shows the page it cited.',
    fix: 'Restore the page at the cited address, or redirect it to the page with the same content.',
  },
  {
    id: 'clicks-page-orphan', tab: 'technical', category: 'Pages that earn visits', severity: 'warning', source: 'gsc', name: 'Orphan pages with Google clicks', sample: 0.04, among: 'orphans',
    why: 'The page earns clicks with no help from the rest of the site. Internal links would make it stronger.',
    fix: 'Link to the page from related pages, starting with the ones that get the most visits.',
  },

  // Technical: redirects
  {
    id: 'redirect-broken', tab: 'technical', category: 'Redirects', severity: 'error', name: 'Redirects to a broken page',
    why: 'The redirect sends visitors and Google to an error.',
    fix: 'Point the redirect at a live page.',
    find: (site) => site.pages.filter(isRedirect).flatMap((page) => {
      const target = redirectTarget(site, page);
      return target && isBroken(target) ? [{ page, detail: `Redirects to ${target.path} (${target.status})` }] : [];
    }),
  },
  {
    id: 'redirect-chain', tab: 'technical', category: 'Redirects', severity: 'warning', name: 'Redirect chains',
    why: 'Each extra hop slows the visit, and Google may stop following a long chain.',
    fix: 'Point the first address straight at the final page.',
    find: (site) => site.pages.filter(isRedirect).flatMap((page) => {
      const target = redirectTarget(site, page);
      return target && isRedirect(target) ? [{ page, detail: `Redirects to ${target.path}, which redirects again` }] : [];
    }),
  },
  {
    id: 'links-to-redirect', tab: 'technical', category: 'Redirects', severity: 'warning', name: 'Pages that link to a redirect',
    why: 'The link works, but every click and every crawl takes an extra hop.',
    fix: 'Change the link to the final address.',
    find: (site) => linkingTo(site, isRedirect, (target) => String(target.status)),
  },
  {
    id: 'redirect-pages', tab: 'technical', category: 'Redirects', severity: 'notice', name: 'Addresses that redirect',
    why: 'Not a problem by itself. Listed so you can check that each redirect is intended.',
    fix: 'Keep the ones you set on purpose. Remove internal links to them (see "Pages that link to a redirect").',
    find: (site) => site.pages.filter(isRedirect).map((page) => {
      const target = redirectTarget(site, page);
      if (!target) return { page, detail: `Returns ${page.status}` };
      return { page, detail: target.path === page.path ? `Another address of ${target.path} that redirects to it` : `Redirects to ${target.path}` };
    }),
  },

  // Technical: indexing
  {
    id: 'canonical-broken', tab: 'technical', category: 'Indexing', severity: 'error', name: 'Canonical points to a broken or redirected page',
    why: 'Google is asked to index an address that does not answer with a page, so it may index neither.',
    fix: 'Set the canonical to a live page that returns 200.',
    find: (site) => site.pages.filter(isLive).flatMap((page) => {
      const target = canonicalTarget(site, page);
      return target && target.id !== page.id && !isLive(target) ? [{ page, detail: `Canonical: ${target.path} (${target.status})` }] : [];
    }),
  },
  {
    id: 'noindex', tab: 'technical', category: 'Indexing', severity: 'warning', name: 'Pages set to noindex',
    why: 'Google is told to keep these pages out of its index.',
    fix: 'Remove the noindex tag if the page should be found in Google.',
    find: (site) => site.pages.filter((page) => isLive(page) && page.reason === 'noindex').map((page) => ({ page, detail: 'Has a noindex tag' })),
  },
  {
    id: 'canonical-elsewhere', tab: 'technical', category: 'Indexing', severity: 'notice', name: 'Canonical points to another page',
    why: 'Google is asked to index the other page instead of this one.',
    fix: 'Check that each one is intended, and link to the canonical page instead of this one.',
    find: (site) => site.pages.filter((page) => isLive(page) && page.reason === 'canonical').map((page) => {
      const target = canonicalTarget(site, page);
      return { page, detail: target ? `Canonical: ${target.path}` : `Canonical: ${page.canonical ?? 'another address'}` };
    }),
  },
  {
    id: 'google-not-indexed', tab: 'technical', category: 'Indexing', severity: 'warning', source: 'gsc', name: 'Not indexed by Google', sample: 0.03,
    why: 'Google knows the page and left it out of its index.',
    fix: 'Open the page in Search Console to see the reason, then improve the page or merge it into a stronger one.',
    note: 'Checked for tracked pages only.',
  },

  // Technical: sitemap
  {
    id: 'sitemap-broken', tab: 'technical', category: 'Sitemap', severity: 'error', name: 'Sitemap lists an address that does not return 200',
    why: 'The sitemap should only list pages you want indexed. Errors and redirects in it waste crawling.',
    fix: 'Remove the address from the sitemap, or list the final live address.',
    find: (site) => site.pages.filter((page) => page.inSitemap && !isLive(page)).map((page) => ({ page, detail: `Returns ${page.status}` })),
  },
  {
    id: 'sitemap-nonindexable', tab: 'technical', category: 'Sitemap', severity: 'warning', name: 'Sitemap lists a page that is not indexable',
    why: 'The sitemap asks Google to index a page that the page itself asks Google to leave out.',
    fix: 'Remove the page from the sitemap, or make it indexable.',
    find: (site) => site.pages.filter((page) => page.inSitemap && isLive(page) && !page.indexable).map((page) => ({ page, detail: page.reason === 'canonical' ? 'Canonical points to another page' : 'Not indexable' })),
  },
  {
    id: 'not-in-sitemap', tab: 'technical', category: 'Sitemap', severity: 'notice', name: 'Indexable pages missing from the sitemap',
    why: 'Google can still find them through links, but new and changed pages are picked up more slowly.',
    fix: 'Add the pages you want indexed to the sitemap.',
    find: (site) => site.pages.filter((page) => isLive(page) && page.indexable && !page.inSitemap).map((page) => ({ page, detail: 'Indexable, not in the sitemap' })),
  },

  // Technical: links
  {
    id: 'broken-internal-links', tab: 'technical', category: 'Links', severity: 'error', name: 'Pages with broken internal links',
    why: 'A visitor who clicks lands on an error, and the link passes nothing on.',
    fix: 'Change each link to a live page, or remove it.',
    find: (site) => linkingTo(site, isBroken, (target) => String(target.status)),
  },
  {
    id: 'orphans', tab: 'technical', category: 'Links', severity: 'warning', name: 'Orphan pages',
    why: 'No page on the site links to it, so visitors cannot reach it and Google finds it only through the sitemap.',
    fix: 'Link to the page from a related page, or remove it if it is not needed.',
    find: (site) => site.pages.filter((page) => isLive(page) && page.id !== 'home' && site.ins(page.id, 'all').length === 0).map((page) => ({ page, detail: 'No internal links in' })),
  },
  {
    id: 'editorial-orphans', tab: 'technical', category: 'Links', severity: 'warning', name: 'Pages with no editorial links in',
    why: 'The page is linked only from menus, footers or automatic blocks, which tell Google little about it.',
    fix: 'Add a link in the text of a related page.',
    find: (site) => site.pages.filter((page) => isLive(page) && page.id !== 'home' && site.ins(page.id, 'all').length > 0 && site.ins(page.id, 'editorial').length === 0).map((page) => ({ page, detail: `${many(site.ins(page.id, 'all').length, 'link')} in, none editorial` })),
  },
  {
    id: 'links-to-nonindexable', tab: 'technical', category: 'Links', severity: 'warning', name: 'Pages that link to a non-indexable page',
    why: 'The link leads to a page Google is asked to leave out of its index.',
    fix: 'Link to the indexable version of the page.',
    find: (site) => linkingTo(site, (target) => isLive(target) && !target.indexable, () => 'not indexable'),
  },
  {
    id: 'deep-pages', tab: 'technical', category: 'Links', severity: 'notice', name: `Pages more than ${DEPTH_MAX} clicks from the home page`,
    why: 'Pages far from the home page are crawled less often and get fewer visits.',
    fix: 'Link to the page from a page closer to the home page.',
    find: (site) => site.pages.filter((page) => isLive(page) && site.depth[page.id] > DEPTH_MAX).map((page) => ({ page, detail: `${site.depth[page.id]} clicks from the home page` })),
  },
  {
    id: 'nofollow-internal', tab: 'technical', category: 'Links', severity: 'notice', name: 'Pages with nofollow internal links',
    why: 'A nofollow link to your own page tells Google not to follow it.',
    fix: 'Remove nofollow from links between your own pages.',
    find: (site) => site.pages.filter(isLive).flatMap((page) => {
      const count = site.outs(page.id).filter((link) => link.rel === 'nofollow').length;
      return count > 0 ? [{ page, detail: `${many(count, 'nofollow link')} to your own pages` }] : [];
    }),
  },
  {
    id: 'broken-external-links', tab: 'technical', category: 'Links', severity: 'warning', name: 'Pages with broken external links', sample: 0.04,
    why: 'A link to another website leads to an error, which looks neglected to visitors.',
    fix: 'Update the link to a working address, or remove it.',
  },

  // Technical: security, languages, speed
  {
    id: 'mixed-content', tab: 'technical', category: 'Security', severity: 'warning', name: 'HTTPS pages that load HTTP resources', sample: 0.02,
    why: 'Browsers block or flag images and scripts loaded over HTTP on a secure page.',
    fix: 'Load every image, script and style over HTTPS.',
  },
  {
    id: 'hreflang', tab: 'technical', category: 'Languages', severity: 'warning', name: 'Hreflang errors', sample: 0.03,
    why: 'A wrong language code or a missing return link makes Google ignore the language versions.',
    fix: 'Use valid language codes and make each version link back to the others.',
  },
  {
    id: 'slow-pages', tab: 'technical', category: 'Speed', severity: 'warning', name: 'Slow pages', sample: 0.05,
    why: 'The page took long to answer in the crawl. Slow pages lose visitors and are crawled less.',
    fix: 'Check the server response time and the size of the page.',
  },

  // On-page: titles
  {
    id: 'title-missing', tab: 'on-page', category: 'Titles', severity: 'error', name: 'Pages without a title',
    why: 'The title is the line people see in Google. Without one, Google writes its own.',
    fix: 'Give each page a title that says what it is about.',
    find: (site) => site.pages.filter((page) => isLive(page) && titleOf(page) === '').map((page) => ({ page, detail: 'No title' })),
  },
  {
    id: 'title-duplicate', tab: 'on-page', category: 'Titles', severity: 'warning', name: 'Pages that share a title',
    why: 'Google cannot tell the pages apart from their titles, and neither can a searcher.',
    fix: 'Write a title for each page that names what is different about it.',
    find: (site) => {
      const groups = new Map();
      site.pages.filter((page) => isLive(page) && page.indexable && titleOf(page) !== '').forEach((page) => {
        const key = titleOf(page).toLowerCase();
        groups.set(key, [...(groups.get(key) ?? []), page]);
      });
      return [...groups.values()].filter((group) => group.length > 1).flatMap((group) => group.map((page) => {
        const others = group.filter((other) => other.id !== page.id);
        return { page, detail: andMore(`Same title as ${others[0].path}`, others.length - 1) };
      }));
    },
  },
  {
    id: 'title-long', tab: 'on-page', category: 'Titles', severity: 'notice', name: `Titles over ${TITLE_MAX} characters`,
    why: 'Google cuts long titles off, so the end may not show.',
    fix: 'Put the main words first and keep the title short.',
    find: (site) => site.pages.filter((page) => isLive(page) && titleOf(page).length > TITLE_MAX).map((page) => ({ page, detail: `${titleOf(page).length} characters` })),
  },
  {
    id: 'title-short', tab: 'on-page', category: 'Titles', severity: 'notice', name: `Titles under ${TITLE_MIN} characters`,
    why: 'A very short title says little about the page and leaves room unused in Google.',
    fix: 'Add what the page offers and who it is for.',
    find: (site) => site.pages.filter((page) => isLive(page) && titleOf(page) !== '' && titleOf(page).length < TITLE_MIN).map((page) => ({ page, detail: `${titleOf(page).length} characters` })),
  },

  // On-page: how the result does in Google, from Search Console
  {
    id: 'low-ctr', tab: 'on-page', category: 'Search results', severity: 'notice', source: 'gsc', name: 'Pages with a top 10 average position and a low CTR', sample: 0.04,
    why: 'People see the result and pick another one. The title or the description is not earning the click.',
    fix: 'Rewrite the title and the meta description to say what the searcher gets.',
  },

  // On-page: descriptions, headings, content, images, structured data, social tags
  {
    id: 'description-missing', tab: 'on-page', category: 'Descriptions', severity: 'warning', name: 'Pages without a meta description', sample: 0.07,
    why: 'Google writes its own text under the title, which may not sell the page.',
    fix: 'Write one or two sentences that say what the visitor gets.',
  },
  {
    id: 'description-duplicate', tab: 'on-page', category: 'Descriptions', severity: 'notice', name: 'Pages that share a meta description', sample: 0.04,
    why: 'The same text under several results gives a searcher no reason to pick one.',
    fix: 'Write a description for each page.',
  },
  {
    id: 'h1-missing', tab: 'on-page', category: 'Headings', severity: 'warning', name: 'Pages without an H1', sample: 0.1,
    why: 'The H1 tells visitors and Google what the page is about.',
    fix: 'Add one H1 that names the topic of the page.',
  },
  {
    id: 'h1-multiple', tab: 'on-page', category: 'Headings', severity: 'notice', name: 'Pages with more than one H1', sample: 0.05,
    why: 'Several main headings blur what the page is about.',
    fix: 'Keep one H1 and turn the others into H2.',
  },
  {
    id: 'thin-content', tab: 'on-page', category: 'Content', severity: 'warning', name: 'Pages with little text', sample: 0.06,
    why: 'A page with very little text rarely answers a search well enough to rank.',
    fix: 'Add what a visitor needs to know, or merge the page into a fuller one.',
  },
  {
    id: 'duplicate-content', tab: 'on-page', category: 'Content', severity: 'warning', name: 'Pages with the same content', sample: 0.02,
    why: 'Google picks one of the copies to show and may pick the wrong one.',
    fix: 'Keep one page and redirect or set a canonical on the others.',
  },
  {
    id: 'image-alt', tab: 'on-page', category: 'Images', severity: 'notice', name: 'Pages with images that have no alt text', sample: 0.12,
    why: 'Screen readers and Google read the alt text to know what an image shows.',
    fix: 'Describe each meaningful image in a few words.',
  },
  {
    id: 'broken-images', tab: 'on-page', category: 'Images', severity: 'error', name: 'Pages with broken images', sample: 0.01,
    why: 'Visitors see an empty box where the image should be.',
    fix: 'Upload the image again or remove it from the page.',
  },
  {
    id: 'schema-errors', tab: 'on-page', category: 'Structured data', severity: 'warning', name: 'Pages with structured data errors', sample: 0.03,
    why: 'Google ignores markup it cannot read, so the page loses its rich result.',
    fix: 'Fix the fields the validator reports.',
  },
  {
    id: 'social-tags', tab: 'on-page', category: 'Social tags', severity: 'notice', name: 'Pages without Open Graph tags', sample: 0.08,
    why: 'A shared link shows without the right title or image.',
    fix: 'Add a title, a description and an image tag for sharing.',
  },

  // On-page: addresses
  {
    id: 'url-format', tab: 'on-page', category: 'Addresses', severity: 'notice', name: 'Addresses with capitals or underscores',
    why: 'Addresses are easier to read, type and share in lower case with hyphens.',
    fix: 'Use lower case and hyphens for new pages. Change an old address only with a redirect.',
    find: (site) => site.pages.filter(isLive).flatMap((page) => {
      const found = [/[A-Z]/.test(page.path) ? 'capitals' : '', page.path.includes('_') ? 'underscores' : ''].filter(Boolean);
      return found.length > 0 ? [{ page, detail: `Has ${found.join(' and ')}` }] : [];
    }),
  },
  {
    id: 'url-long', tab: 'on-page', category: 'Addresses', severity: 'notice', name: `Addresses over ${PATH_MAX} characters`,
    why: 'Long addresses are cut off in Google and are hard to share.',
    fix: 'Use shorter addresses for new pages.',
    find: (site) => site.pages.filter((page) => isLive(page) && page.path.length > PATH_MAX).map((page) => ({ page, detail: `${page.path.length} characters` })),
  },

  // On-page: keywords, from the daily rank checks. Cannibalization has its own page, so its row only points there.
  {
    id: 'off-target', tab: 'on-page', category: 'Keywords', severity: 'warning', source: 'ranks', name: 'Target pages that another page of yours outranks', sample: 0.015,
    why: 'You set this page as the target of a keyword, and Google ranks another page of yours for it.',
    fix: 'Make the target page the better answer, and link to it from the page that ranks.',
  },
  {
    id: 'cannibalization', tab: 'on-page', category: 'Keywords', severity: 'warning', source: 'ranks', name: 'Keywords where your own pages compete',
    why: 'Two of your pages rank for the same keyword and hold each other back.',
    fix: 'Open Cannibalization to see the keywords and the pages involved.',
    link: { href: '#/cannibalization', label: 'Open Cannibalization' },
  },
];

// -------------------------------------------------------------------------------------------------
// Running the checks

/** One result per check: the check, its findings (`{ page, detail }`), and what kind of result it is. */
export function runAudit(site) {
  // A sample check marks pages its name can be true of: a "broken or redirected" check only pages the crawl found so
  const pools = {
    live: site.pages.filter(isLive),
    unreachable: site.pages.filter((page) => !isLive(page)),
    orphans: site.pages.filter((page) => isLive(page) && page.id !== 'home' && site.ins(page.id, 'all').length === 0),
  };
  const marked = (check) => pools[check.among ?? 'live']
    .filter((page) => bucket(`${check.id}:${page.path}`) < check.sample * 1000)
    .map((page) => ({ page, detail: { unreachable: `Returns ${page.status}`, orphans: 'No internal links in' }[check.among] ?? '' }));
  // The pages of a check, the ones with the most clicks first: that is the order to fix them in
  const ranked = (findings) => findings.map((finding) => ({ ...finding, clicks: sampleClicks(finding.page) })).sort((a, b) => b.clicks - a.clicks || a.page.path.localeCompare(b.page.path));
  return CHECKS.map((check) => {
    const base = { ...check, source: check.source ?? 'crawl' };
    if (check.link) return { ...base, kind: 'link', findings: [], clicks: 0 };
    const findings = ranked(check.find ? check.find(site) : marked(check));
    return { ...base, kind: check.find ? 'crawl' : 'sample', findings, clicks: findings.reduce((sum, finding) => sum + finding.clicks, 0) };
  });
}

/** Results in the order the table shows them: by category as listed, the most severe first inside a category. */
export function sortResults(results) {
  const order = [...new Set(CHECKS.map((check) => check.category))];
  return [...results].sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.findings.length - a.findings.length);
}

/** The strip. Every check that ran counts, as on the live project (Search Console, ranks and AI answers are connected); the Cannibalization link is not a check on pages. */
export function summary(results, pageCount) {
  const ran = results.filter((result) => result.kind !== 'link');
  const pagesWith = (severity) => new Set(ran.filter((result) => !severity || result.severity === severity).flatMap((result) => result.findings.map((finding) => finding.page.id))).size;
  return {
    pages: pageCount,
    withIssue: pagesWith(null),
    error: pagesWith('error'),
    warning: pagesWith('warning'),
    notice: pagesWith('notice'),
    checks: ran.length,
    passed: ran.filter((result) => result.findings.length === 0).length,
    found: Object.fromEntries(TABS.map((tab) => [tab.id, ran.filter((result) => result.tab === tab.id && result.findings.length > 0).length])),
  };
}
