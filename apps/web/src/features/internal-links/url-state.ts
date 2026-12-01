'use client';

import { parseAsString, useQueryStates } from 'nuqs';
import { useCallback, useMemo } from 'react';

import type { InspectorTarget } from '@/lib/inspector/placement';
import {
  parseKeySet,
  parseLanes,
  parseLayoutMode,
  parseMore,
  type LayoutMode,
} from '@/lib/internal-links/journey-codec';
import type { Direction } from '@/lib/internal-links/journey-layout';
import { parseLens, type MapLens } from '@/lib/internal-links/map-focus';
import { parseMapView, type MapTreeId, type MapViewId } from '@/lib/internal-links/graph-view';
import type { MapColourMode } from '@/lib/internal-links/map-graph';
import { checkUrlId, UrlIdError } from '@/lib/internal-links/queries';
import { searchText } from '@/lib/internal-links/search-text';
import { parseLinkScope, type LinkScope } from '@/lib/internal-links/scopes';
import type { ChangeScope, EdgeWorklist, OpportunityStatus } from '@/lib/internal-links/types';

export { PAGE_SORTS } from '@/lib/internal-links/page-sorts';
export { searchText } from '@/lib/internal-links/search-text';

/**
 * What Internal links keeps in its address (the URL state table of plan 03): the tab, the link scope, the
 * link worklists, the searches, and the journey. The filter bars keep their own keys (`useUrlFilters`).
 * `parseLinksSearch` is pure; `useLinksState` only reads and writes the address.
 */

export type LinksTabId = 'journey' | 'map' | 'links' | 'flow' | 'changes' | 'opportunities';

export type LinksKey =
  | 'tab'
  | 'run'
  | 'cs'
  | 'ls'
  | 'os'
  | 'ot'
  | 'oq'
  | 'scope'
  | 'lview'
  | 'lq'
  | 'src'
  | 'tgt'
  | 'focus'
  | 'jv'
  | 'jl'
  | 'jt'
  | 'dir'
  | 'open'
  | 'grp'
  | 'more'
  | 'topen'
  // The Link map: search, auto-generated links drawn, colour, highlight, the selected page and the group lines
  | 'mq'
  | 'mauto'
  | 'mcol'
  | 'mhl'
  | 'mpage'
  | 'mgl'
  // The path view (first and second page) and the changes overlay
  | 'mfrom'
  | 'mto'
  | 'mch'
  // The view of the Link map and, in a tree view, what its lines follow
  | 'mv'
  | 'mt'
  // The inspector's own keys: a write that leaves the page's list (Open in journey) closes the inspector with it
  | 'inspect'
  | 'itab';
export type LinkStatus = 'active' | 'lost' | 'all';
const LINK_STATUSES: readonly LinkStatus[] = ['active', 'lost', 'all'];
export type LinksSearch = Readonly<Partial<Record<LinksKey, string | null | undefined>>>;

const TABS: readonly LinksTabId[] = ['journey', 'map', 'links', 'flow', 'changes', 'opportunities'];
const OPPORTUNITY_STATUSES: readonly OpportunityStatus[] = ['open', 'accepted', 'dismissed'];
const OPPORTUNITY_TIERS: readonly string[] = ['1', '2', '3', '4', '5', '6', '7', '8', 'none'];
const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EDGE_WORKLISTS: readonly EdgeWorklist[] = ['broken_and_redirected', 'links_to_non_indexable'];

export interface LinksState {
  tab: LinksTabId;
  scope: LinkScope;
  edgeWorklist: EdgeWorklist | null;
  lq: string | null;
  /**
   * The Links tab narrowed to the links from or to one page (the inspector's "View all in Links"), and the
   * Journey's focus: each a url id the API would take, or `null` when the address names none or names one that is
   * not an id. A hand-edited id is no reason to fall back to the home page.
   */
  source: string | null;
  target: string | null;
  focus: string | null;
  /**
   * The text of an id the address names and the API would refuse (`src`, `tgt`, `focus`), else `null`. The tab
   * that reads the id shows not found for it (a page that does not exist), instead of reading it as no choice.
   */
  invalid: { src: string | null; tgt: string | null; focus: string | null; run: string | null };
  /**
   * The crawl the address chooses (`run`, a crawl id), or `null` for the latest. A malformed id is `null` here and
   * its text is in `invalid.run`; an id that is well formed but names no crawl of the project is settled by the
   * crawl list (`crawlInView`), not here.
   */
  run: string | null;
  /** The Changes tab's lost links scope (`cs`). */
  changesScope: ChangeScope;
  /** The Links tab's status (`ls`): the links the crawl has, the ones it lost since the crawl before, or both. */
  linkStatus: LinkStatus;
  /** The Opportunities tab's filters: status (`os`), target tier position or `none` (`ot`) and search (`oq`). */
  oppStatus: OpportunityStatus | null;
  oppTier: string | null;
  oppQuery: string | null;
  /** The Journey's view (`jv`): the canvas, the tree list or the Path finder. */
  journeyView: 'canvas' | 'tree' | 'paths';
  treeDir: Direction;
  /** The canvas layout (`jl`): By step unless the address says `tier`. */
  layout: LayoutMode;
  /** The tier lanes turned off in By tier (`jt`), as tier positions; 99 is Untiered. */
  hiddenLanes: Set<number>;
  open: Set<string>;
  groups: Set<string>;
  more: Map<string, number>;
  treeOpen: Set<string>;
  /** The Link map (plan 11, W12): the search, auto-generated links drawn, colour, highlight and the selected page. */
  map: {
    view: MapViewId;
    /** In a tree view: the pages hang by their address, or by the links that lead to them from the home page. */
    tree: MapTreeId;
    query: string;
    includeAuto: boolean;
    colour: MapColourMode;
    lens: MapLens;
    selected: string | null;
    /** Dashed lines from the middle of a group to its pages (plan 12, C5). */
    spokes: boolean;
    /** The path view (plan 13): the first page, the second page, and the changes overlay. */
    pathFrom: string | null;
    pathTo: string | null;
    changes: boolean;
  };
}

const text = searchText;

/**
 * A url id the address names, as the id when the API would take it, as `invalid` with its text when it would
 * refuse it, and as neither when the address names nothing (the key is missing or empty).
 */
function readUrlId(value: string | null | undefined): { id: string | null; invalid: string | null } {
  if (value === null || value === undefined || value === '') return { id: null, invalid: null };
  try {
    return { id: checkUrlId(value), invalid: null };
  } catch (error) {
    if (error instanceof UrlIdError) return { id: null, invalid: value };
    throw error;
  }
}

/** A crawl id the address names: the id when it is a UUID, else its text as `invalid` (never thrown on). */
function readRunId(value: string | null | undefined): { id: string | null; invalid: string | null } {
  if (value === null || value === undefined || value === '') return { id: null, invalid: null };
  // Lowercase, as the API writes ids: the crawl list is matched by equality and the cache key holds the id
  return RUN_ID.test(value) ? { id: value.toLowerCase(), invalid: null } : { id: null, invalid: value };
}

/** The page the inspector names (`?inspect=page:<id>`), in the same terms: a url id, or the text of one not an id. */
export function inspectedPage(target: InspectorTarget | null): { urlId: string | null; invalid: string | null } {
  if (target?.type !== 'page') return { urlId: null, invalid: null };
  const { id, invalid } = readUrlId(target.id);
  return { urlId: id, invalid };
}

export function parseLinksSearch(search: LinksSearch): LinksState {
  const src = readUrlId(search.src);
  const tgt = readUrlId(search.tgt);
  const focus = readUrlId(search.focus);
  const run = readRunId(search.run);
  const tab = TABS.find((candidate) => candidate === search.tab) ?? 'journey';
  const edgeWorklist = EDGE_WORKLISTS.find((list) => list === search.lview) ?? null;
  // The link worklists count links of every scope, so a hand typed address that names none reads All links. Editorial
  // is then written out (`scope=editorial`) by the scope menu, so choosing it is still possible.
  const scopeUnset = search.scope === null || search.scope === undefined || search.scope === '';
  return {
    tab,
    scope: tab === 'links' && edgeWorklist !== null && scopeUnset ? 'all' : parseLinkScope(search.scope),
    edgeWorklist,
    lq: text(search.lq),
    source: src.id,
    target: tgt.id,
    focus: focus.id,
    invalid: { src: src.invalid, tgt: tgt.invalid, focus: focus.invalid, run: run.invalid },
    run: run.id,
    changesScope: search.cs === 'all' ? 'all' : 'editorial',
    linkStatus: LINK_STATUSES.find((status) => status === search.ls) ?? 'active',
    oppStatus: OPPORTUNITY_STATUSES.find((status) => status === search.os) ?? null,
    oppTier: OPPORTUNITY_TIERS.find((tier) => tier === search.ot) ?? null,
    oppQuery: text(search.oq),
    journeyView: search.jv === 'tree' || search.jv === 'paths' ? search.jv : 'canvas',
    treeDir: search.dir === 'in' ? 'in' : 'out',
    layout: parseLayoutMode(search.jl),
    hiddenLanes: parseLanes(search.jt),
    open: parseKeySet(search.open),
    groups: parseKeySet(search.grp),
    more: parseMore(search.more),
    treeOpen: parseKeySet(search.topen),
    map: {
      // The Diagram by address unless the address says otherwise. A path and the changes exist in the Hubs view
      // only, so an address that carries one of them and names no view opens Hubs
      view: parseMapView(search.mv) ?? (readUrlId(search.mfrom).id !== null || search.mch === '1' ? 'hubs' : 'diagram'),
      tree: search.mt === 'links' ? 'links' : 'address',
      query: text(search.mq) ?? '',
      includeAuto: search.mauto === '1',
      colour: search.mcol === 'section' ? 'section' : 'tier',
      lens: parseLens(search.mhl),
      // A path owns the card: with a first page the selected page and without one the second page mean nothing
      selected: readUrlId(search.mfrom).id === null ? readUrlId(search.mpage).id : null,
      // On unless the address says `mgl=0`: the dashed lines of a group are part of the picture now
      spokes: search.mgl !== '0',
      pathFrom: readUrlId(search.mfrom).id,
      pathTo: readUrlId(search.mfrom).id === null ? null : readUrlId(search.mto).id,
      changes: search.mch === '1',
    },
  };
}

const PARSERS = {
  tab: parseAsString,
  run: parseAsString,
  cs: parseAsString,
  ls: parseAsString,
  os: parseAsString,
  ot: parseAsString,
  oq: parseAsString,
  scope: parseAsString,
  lview: parseAsString,
  lq: parseAsString,
  src: parseAsString,
  tgt: parseAsString,
  focus: parseAsString,
  jv: parseAsString,
  jl: parseAsString,
  jt: parseAsString,
  dir: parseAsString,
  open: parseAsString,
  grp: parseAsString,
  more: parseAsString,
  topen: parseAsString,
  mq: parseAsString,
  mauto: parseAsString,
  mcol: parseAsString,
  mhl: parseAsString,
  mpage: parseAsString,
  mgl: parseAsString,
  mfrom: parseAsString,
  mto: parseAsString,
  mch: parseAsString,
  mv: parseAsString,
  mt: parseAsString,
  inspect: parseAsString,
  itab: parseAsString,
} satisfies Record<LinksKey, typeof parseAsString>;

export type SetLinksSearch = (
  values: Partial<Record<LinksKey, string | null>>,
  options?: { history?: 'push' | 'replace' },
) => void;

/** The page's state from the address; nothing is written on load. */
export function useLinksState(): { state: LinksState; setSearch: SetLinksSearch } {
  const [search, setState] = useQueryStates(PARSERS, { history: 'replace' });
  const state = useMemo(() => parseLinksSearch(search), [search]);
  const setSearch = useCallback<SetLinksSearch>(
    (values, { history = 'replace' } = {}) => {
      void setState(values, { history });
    },
    [setState],
  );
  return { state, setSearch };
}
