import type { MapGraph, MapNode } from './map-graph';
import { matchesSearch, normaliseSearch } from './map-search';

/**
 * A highlight of the Link map: the pages most linked to, pages nothing links to, pages that link nowhere on, pages
 * in the menu or footer.
 */
export type MapLens = 'none' | 'topIn' | 'isolated' | 'noIn' | 'deadEnd' | 'starved' | 'sitewide';

export const MAP_LENSES: readonly MapLens[] = ['none', 'topIn', 'isolated', 'noIn', 'deadEnd', 'starved', 'sitewide'];

/** The problems the chips on the canvas count, in this order: the ones that most often need a fix. */
export const PROBLEM_LENSES: readonly MapLens[] = ['isolated', 'deadEnd', 'starved', 'noIn'];

/** A money page (tier 1) that fewer pages link to than this is starved. */
export const STARVED_BELOW = 5;

/** Share of the pages "Most links in" lights, with a floor and a ceiling so a small or a large crawl stays readable. */
const TOP_SHARE = 0.1;
const TOP_MIN = 5;
const TOP_MAX = 30;

/** The pages with the most links in: a tenth of the map, 5 to 30 pages, none with no link in. Ties go by address. */
export function topInIds(graph: MapGraph): ReadonlySet<string> {
  const size = Math.min(TOP_MAX, Math.max(TOP_MIN, Math.round(graph.nodes.length * TOP_SHARE)));
  const ranked = graph.nodes
    .filter((node) => node.linksIn > 0)
    .sort((a, b) => b.linksIn - a.linksIn || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return new Set(ranked.slice(0, size).map((node) => node.id));
}

/** How much bigger the pages a highlight picks out are drawn, and how much smaller the rest. */
const LENS_BIG = 1.7;
const LENS_SMALL = 0.8;

/**
 * The size of a dot follows the highlight: a page the highlight picks out is drawn bigger, the others a little
 * smaller. Null (every dot at its own size) when nothing is highlighted.
 */
export function lensWeights(
  graph: MapGraph,
  lens: MapLens,
  lit: ReadonlySet<string> | null,
): ReadonlyMap<string, number> | null {
  if (lens === 'none' || lit === null) return null;
  return new Map(graph.nodes.map((node) => [node.id, lit.has(node.id) ? LENS_BIG : LENS_SMALL]));
}

const LENS_TEST: Readonly<Record<Exclude<MapLens, 'topIn'>, (node: MapNode) => boolean>> = {
  none: () => true,
  isolated: (node) => node.linksIn + node.linksOut === 0,
  starved: (node) => node.tierPosition === 1 && node.linksIn < STARVED_BELOW,
  noIn: (node) => node.linksIn === 0,
  deadEnd: (node) => node.linksIn > 0 && node.linksOut === 0,
  sitewide: (node) => node.sitewideFrom > 0,
};

export const parseLens = (value: string | null | undefined): MapLens =>
  MAP_LENSES.find((lens) => lens === value) ?? 'none';

export interface MapFocus {
  /** The page clicked, when it is on the map. */
  selected: string | null;
  /** Pages that link to the selected page, and pages it links to. Empty when no page is selected. */
  sources: ReadonlySet<string>;
  targets: ReadonlySet<string>;
  /** The pages in the light; null when nothing narrows the map. */
  lit: ReadonlySet<string> | null;
  /** The light is a search: the count of its pages is shown beside the box. */
  searching: boolean;
}

const EMPTY: ReadonlySet<string> = new Set();

/**
 * What is lit (plan 11, W6 and W7). A selected page wins: it and the pages it links with. Otherwise the pages
 * that pass the highlight and contain the search text in their address or title.
 */
export function focusOf(
  graph: MapGraph,
  { selected, query, lens, host }: { selected: string | null; query: string; lens: MapLens; host: string },
): MapFocus {
  if (selected !== null && graph.byId.has(selected)) {
    const sources = new Set(graph.edges.filter((edge) => edge.to === selected).map((edge) => edge.from));
    const targets = new Set(graph.edges.filter((edge) => edge.from === selected).map((edge) => edge.to));
    return { selected, sources, targets, lit: new Set([selected, ...sources, ...targets]), searching: false };
  }
  const search = normaliseSearch(query, host);
  if (search.text === '' && lens === 'none') {
    return { selected: null, sources: EMPTY, targets: EMPTY, lit: null, searching: false };
  }
  const top = lens === 'topIn' ? topInIds(graph) : null;
  const passes = (node: MapNode): boolean =>
    top === null ? LENS_TEST[lens === 'topIn' ? 'none' : lens](node) : top.has(node.id);
  const lit = new Set(graph.nodes.filter((node) => passes(node) && matchesSearch(node, search)).map((node) => node.id));
  return { selected: null, sources: EMPTY, targets: EMPTY, lit, searching: search.text !== '' };
}

/** How many pages each problem finds on the map, for the chips on the canvas. */
export function problemCounts(graph: MapGraph): ReadonlyMap<MapLens, number> {
  return new Map(
    PROBLEM_LENSES.map((lens): [MapLens, number] => [
      lens,
      graph.nodes.filter(LENS_TEST[lens as Exclude<MapLens, 'topIn'>]).length,
    ]),
  );
}
