/**
 * The audit of the crawl in view, run once per crawl and shared by the pages that show it: the Issues page (issues.js)
 * and the pages table and inspector under Pages (il-pages.js, il-drawer.js). The checks themselves are in issues-data.js.
 *
 * Every check that ran counts towards a page's issues, the ones that read Search Console, rank checks, Google Analytics and
 * AI answers included (the live project has them connected). The link to Cannibalization never does, as in the totals of the Issues page.
 */
import { runAudit, sortResults, summary } from './issues-data.js';
import { activePages, currentCrawl, depth, ins, outs, pageById } from './il-model.js';

let kept = { crawl: null };

/** `{ crawl, site, results, totals, byPage }` of the crawl in view. `byPage` maps a page id to its issues. */
export function audit() {
  const crawl = currentCrawl();
  if (kept.crawl !== crawl.id) {
    // The link lookups walk every link of the site; each page is asked several times, so the answers are kept
    const memo = (lookup) => {
      const answers = new Map();
      return (id, scope = 'all') => {
        const key = `${scope}:${id}`;
        if (!answers.has(key)) answers.set(key, lookup(id, scope));
        return answers.get(key);
      };
    };
    const pages = activePages();
    const site = { pages, byId: pageById, outs: memo(outs), ins: memo(ins), depth };
    const results = sortResults(runAudit(site));
    const byPage = new Map();
    results.filter((result) => result.kind !== 'link').forEach((result) => result.findings.forEach(({ page, detail }) => {
      const entry = byPage.get(page.id) ?? { error: 0, warning: 0, notice: 0, items: [] };
      entry[result.severity] += 1;
      entry.items.push({ id: result.id, name: result.name, severity: result.severity, tab: result.tab, detail });
      byPage.set(page.id, entry);
    }));
    kept = { crawl: crawl.id, site, results, totals: summary(results, pages.length), byPage };
  }
  return kept;
}

const NONE = { error: 0, warning: 0, notice: 0, items: [] };

/** The issues of one page in the crawl in view: counts by severity and the checks, most severe first. */
export function issuesOf(pageId) {
  const entry = audit().byPage.get(pageId) ?? NONE;
  const order = { error: 0, warning: 1, notice: 2 };
  return { ...entry, total: entry.error + entry.warning + entry.notice, items: [...entry.items].sort((a, b) => order[a.severity] - order[b.severity]) };
}
