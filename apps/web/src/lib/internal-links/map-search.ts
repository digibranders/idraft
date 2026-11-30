import type { MapNode } from './map-graph';

/**
 * What the search box of the Link map means by its text (plan 14, R9). A full address (with a protocol, or starting
 * with the site's own host) is one page: its path, matched exactly, whatever the protocol, host, query, fragment or
 * trailing slash. Anything else is a part of an address or title, matched anywhere.
 */
export interface SearchText {
  /** Lower case: a path for an address, the trimmed text otherwise. */
  text: string;
  address: boolean;
}

export function normaliseSearch(raw: string, host: string): SearchText {
  const lower = raw.trim().toLowerCase();
  const withoutProtocol = lower.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  const own = host.trim().toLowerCase();
  const typedHost =
    own !== '' &&
    (withoutProtocol === own ||
      withoutProtocol.startsWith(`${own}/`) ||
      withoutProtocol === `www.${own}` ||
      withoutProtocol.startsWith(`www.${own}/`));
  if (withoutProtocol === lower && !typedHost) return { text: lower, address: false };
  const slash = withoutProtocol.indexOf('/');
  let path = slash === -1 ? '/' : withoutProtocol.slice(slash);
  path = path.replace(/[?#].*$/, '');
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return { text: path === '' ? '/' : path, address: true };
}

/** Whether a page is what the search text asks for. An empty text matches every page. */
export function matchesSearch(node: Pick<MapNode, 'path' | 'title'>, search: SearchText): boolean {
  if (search.text === '') return true;
  const path = node.path.toLowerCase();
  // A pasted address is one page; other text is a part of an address or title
  if (search.address) return path === search.text;
  return path.includes(search.text) || node.title.toLowerCase().includes(search.text);
}

export interface Suggestion {
  id: string;
  path: string;
  title: string;
  /** The address is exactly the text: Enter takes it. */
  exact: boolean;
}

/** The most pages the box offers. */
export const MAX_SUGGESTIONS = 7;

/** The pages the text may mean, best first: the exact address, then addresses that start with it, then the rest. */
export function suggestions(nodes: readonly MapNode[], raw: string, host: string): Suggestion[] {
  const search = normaliseSearch(raw, host);
  if (search.text === '') return [];
  const rank = (node: MapNode): number => {
    const path = node.path.toLowerCase();
    if (path === search.text) return 0;
    if (search.address) return 9;
    if (path.startsWith(search.text)) return 1;
    if (path.includes(search.text)) return 2;
    return node.title.toLowerCase().includes(search.text) ? 3 : 9;
  };
  return nodes
    .map((node) => ({ node, rank: rank(node) }))
    .filter((item) => item.rank < 9)
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        b.node.linksIn + b.node.linksOut - (a.node.linksIn + a.node.linksOut) ||
        (a.node.path < b.node.path ? -1 : a.node.path > b.node.path ? 1 : 0),
    )
    .slice(0, MAX_SUGGESTIONS)
    .map(({ node, rank: r }) => ({ id: node.id, path: node.path, title: node.title, exact: r === 0 }));
}
