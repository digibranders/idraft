/* global window, URLSearchParams */
/**
 * Link map, graph style: the addresses that cannot be indexed, for the production set.
 *
 * The production graph (il-data-prod.js) holds live pages only, so on its own every dot would be green. The older
 * real crawl of the same site (il-data-real.js, 17 Nov) also found redirects, error pages and pages whose canonical
 * is another page. Those addresses are added here with the link that led to them, so the graph shows what a full
 * crawl shows. They are real addresses with their real status, from a crawl one week older than the live pages.
 * The other data sets carry such addresses themselves and get nothing added.
 */
const param = new URLSearchParams(window.location.search).get('data');
const REAL = param ? null : (await import('./il-data-real.js')).REAL;

/**
 * @param {Array<{id: string, path: string}>} live the pages of the set in view
 * @returns {{ pages: Array<object>, links: Array<{from: string, to: string, placement: string, rel: string}> }}
 */
export function olderProblemAddresses(live) {
  if (!REAL) return { pages: [], links: [] };
  const liveByPath = new Map(live.map((page) => [page.path, page.id]));
  const realById = new Map(REAL.pages.map((page) => [page.id, page]));
  const found = REAL.pages.filter((page) => (page.status !== 200 || !page.indexable || page.redirect) && !liveByPath.has(page.path));
  const idOf = new Map(found.map((page) => [page.id, `x:${page.id}`]));
  const pages = found.map((page) => {
    const target = page.redirect ? liveByPath.get(realById.get(page.redirect)?.path) : undefined;
    return { id: idOf.get(page.id), path: page.path, title: page.title, status: page.status, indexable: false, reason: page.reason, redirect: target };
  });
  const links = REAL.links.flatMap(([from, to, , placement, rel]) => {
    const source = liveByPath.get(realById.get(from)?.path);
    return idOf.has(to) && source ? [{ from: source, to: idOf.get(to), placement, rel }] : [];
  });
  return { pages, links };
}
