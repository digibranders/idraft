'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';

import { SkeletonRows } from '../crawl-states';
import { LinksDropped } from '../links-dropped';
import type { LinksTabContext } from '../tabs';
import { ClickPathsStage } from './click-paths-stage';
import { GraphStage } from './graph-stage';
import { MapFoot } from './map-foot';
import { MapHelp } from './map-help';
import { MapHint } from './map-hint';
import { MapLensPanel, MapPagePanel, type MapCardFacts, type PageRow } from './map-panel';
import { MapPathCard } from './map-path-card';
import { MapProblems } from './map-problems';
import { MapSettings } from './map-settings';
import { MapToolbar } from './map-toolbar';
import { useMapChanges } from './use-map-changes';
import { forgetGraphPlaces, type LinkGraphCanvasHandle } from '@/components/app/link-map/link-graph-canvas';
import { LinkMapCanvas, type LinkMapCanvasHandle } from '@/components/app/link-map/link-map-canvas';
import { MAP_PANEL } from '@/components/app/link-map/map-room';
import type { PointStyle } from '@/components/app/link-map/draw-map';
import { Banner } from '@/components/app/status/banner';
import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { prefersReducedMotion } from '@/lib/charts/rich-style';
import { csvBlob, downloadBlob, safeText } from '@/lib/csv/csv-write';
import { linkTree, sectionTree } from '@/lib/internal-links/graph-tree';
import {
  GRAPH_DEFAULTS,
  keepGraphSettings,
  linkIndex,
  readGraphSettings,
  type GraphSettings,
  type MapTreeId,
  type MapViewId,
} from '@/lib/internal-links/graph-view';
import type { ClusterNode } from '@/lib/internal-links/map-cluster';
import { focusOf, lensWeights, problemCounts, type MapLens } from '@/lib/internal-links/map-focus';
import { shortestPath } from '@/lib/internal-links/map-path';
import {
  colourGroups,
  summarise,
  toMapGraph,
  type MapColour,
  type MapColourGroup,
  type MapColourMode,
} from '@/lib/internal-links/map-graph';
import { linkGraphQuery, pageDetailQuery } from '@/lib/internal-links/queries';
import { tierLabel } from '@/lib/internal-links/tiers';
import { cn } from '@/lib/utils';

const HELP_ID = 'link-map-help';
const HUBS_IMAGE = 'link-map-hubs.png';
const NO_HIDDEN: ReadonlySet<string> = new Set();

/** The message of the name of each highlight, for the title of the list of its pages. */
const LENS_NAME = {
  none: 'lensNone',
  topIn: 'lensTopIn',
  isolated: 'lensIsolated',
  noIn: 'lensNoIn',
  deadEnd: 'lensDeadEnd',
  starved: 'lensStarved',
  sitewide: 'lensSitewide',
} as const satisfies Record<MapLens, string>;

/** The browser's own full screen is on. (`fullscreenElement` is `null` when it is off; a test browser may not have it.) */
const inFullScreen = (): boolean => Boolean(document.fullscreenElement);

/** What the canvas fills a dot with, and its rim, as the design tokens it reads (a palette slot is `chart-n`). */
function styleOfColour(colour: MapColour): PointStyle {
  switch (colour.kind) {
    case 'palette':
      return { token: `chart-${String(colour.index + 1)}` };
    case 'other':
      return { token: 'chart-other' };
    case 'named':
      return { token: colour.name, outline: 'border-strong' };
    case 'hollow':
      return { token: 'surface', outline: 'border-strong' };
  }
}

/** The Link map tab (plans 11 and 12, mock `il-map.js`): every live page of the crawl as clouds on a canvas. */
export function MapTab({ context }: { context: LinksTabContext }): ReactElement {
  const t = useTranslations('internalLinks.map');
  const untiered = useTranslations('internalLinks.filters')('untiered');
  const common = useTranslations('common');
  const { scope, state, setSearch, tiers, crawl, registerExport, host } = context;
  const { view, tree: treeId, query, includeAuto, colour: colourMode, lens, selected, spokes } = state.map;
  // The three tree views share one stage, the Click paths ladder has its own; the path between two pages and the
  // changes exist in the Hubs view only
  const hubs = view === 'hubs';
  const ladder = view === 'paths';
  const layout = hubs || ladder ? null : view;
  const pathFrom = hubs ? state.map.pathFrom : null;
  const pathTo = hubs ? state.map.pathTo : null;
  const changesOn = hubs && state.map.changes;

  // The map in view stays while the other links are read, so the toolbar (and the focus in it) is not replaced by a skeleton
  const read = useQuery({
    ...linkGraphQuery(scope, includeAuto, crawl.run),
    enabled: crawl.linksAvailable,
    placeholderData: keepPreviousData,
  });
  const answer = read.data?.data;
  // The words above the map name the links of the map drawn, which is the old one while the new one is read
  const drawnAuto = answer?.include_auto ?? includeAuto;
  const graph = useMemo(() => (answer === undefined ? null : toMapGraph(answer, tiers)), [answer, tiers]);

  // What the address does not keep: legend switches, the help, full screen
  const [hiddenState, setHiddenState] = useState<{ mode: MapColourMode; keys: ReadonlySet<string> }>({
    mode: colourMode,
    keys: NO_HIDDEN,
  });
  // Switches belong to the colouring they were made in: another colouring starts with every group on. A tree view
  // has no switches: its legend only says what the colours stand for
  const hidden = hubs && hiddenState.mode === colourMode ? hiddenState.keys : NO_HIDDEN;
  // The settings of the tree views last while the page is open; Reset also forgets what was folded and dropped
  const [settings, setSettings] = useState<GraphSettings>(readGraphSettings);
  const [resets, setResets] = useState(0);
  const changeSettings = useCallback((patch: Partial<GraphSettings>) => {
    setSettings((was) => {
      const next = { ...was, ...patch };
      keepGraphSettings(next);
      return next;
    });
  }, []);
  const graphCanvas = useRef<LinkGraphCanvasHandle>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  // Page links stay out of sight at rest
  const [allLinks, setAllLinks] = useState(false);
  // The first press on the canvas takes the hint away; a press on a chip under a column asks a list for the keys
  const [pressed, setPressed] = useState(false);
  const [focusList, setFocusList] = useState<{ side: 'left' | 'right'; asked: number } | null>(null);
  const [maximised, setMaximised] = useState(false);
  const canvas = useRef<LinkMapCanvasHandle>(null);

  const colour = useMemo(
    () => (graph === null ? null : colourGroups(graph, colourMode, tiers)),
    [graph, colourMode, tiers],
  );
  const focus = useMemo(
    () => (graph === null ? null : focusOf(graph, { selected, query, lens, host })),
    [graph, selected, query, lens, host],
  );
  const summary = useMemo(() => (graph === null ? null : summarise(graph)), [graph]);
  const node = selected === null ? undefined : graph?.byId.get(selected);

  // A tree by link path follows the links the map draws (Settings, Links), so the tree, the links a page lights
  // and the counts on its plate all speak of the same links
  const trees = useMemo(() => {
    if (graph === null || layout === null) return null;
    if (treeId === 'address') return { ...sectionTree({ pages: graph.nodes, home: graph.homeId }), id: treeId };
    return {
      ...linkTree({ pages: graph.nodes, links: graph.edges, home: graph.homeId }),
      folders: new Map<string, string>(),
      id: treeId,
    };
  }, [graph, layout, treeId]);
  const deepest = useMemo(() => (trees === null ? 1 : Math.max(1, ...trees.depth.values())), [trees]);
  const index = useMemo(
    () =>
      graph === null
        ? null
        : linkIndex(
            graph.nodes.map((page) => page.id),
            graph.edges,
          ),
    [graph],
  );

  // A size for each dot while a highlight is on: the pages it picks out are drawn bigger
  const weights = useMemo(
    () =>
      graph === null || lens === 'none'
        ? null
        : lensWeights(graph, lens, focusOf(graph, { selected: null, query, lens, host }).lit),
    [graph, lens, query, host],
  );
  // Pages of the first tier carry a thin ring while the highlight is Most links in
  const rings = useMemo(
    () =>
      new Set(
        lens === 'topIn' && graph !== null ? graph.nodes.filter((n) => n.tierPosition === 1).map((n) => n.id) : [],
      ),
    [graph, lens],
  );

  // The path view: the fewest clicks over the links drawn, found in the browser (the graph holds every drawn link)
  const path = useMemo(() => {
    if (graph === null || pathFrom === null || !graph.byId.has(pathFrom)) return null;
    const second = pathTo !== null && graph.byId.has(pathTo) ? pathTo : null;
    const found = second === null ? null : shortestPath(graph.edges, pathFrom, second);
    const steps = found !== null && found.length > 1 ? found : null;
    return {
      from: pathFrom,
      to: second,
      steps,
      none: second !== null && steps === null,
      route: steps ?? [pathFrom],
    };
  }, [graph, pathFrom, pathTo]);

  // Changes since the last crawl, read only while the overlay is on
  const changes = useMapChanges(scope, crawl.run, changesOn && crawl.linksAvailable);
  const overlay = changes.changes;

  // What the page read adds to the card: a figure only where the API has one
  const detail = useQuery({
    ...pageDetailQuery(scope, node?.id ?? '1', 'editorial', crawl.run),
    enabled: node !== undefined && crawl.linksAvailable,
  });
  const facts = useMemo((): MapCardFacts | undefined => {
    const read = detail.data?.data;
    if (read === undefined || node === undefined || read.page.url_id !== node.id) return undefined;
    const ranks = read.extras.keywords.flatMap((row) => (row.rank === null || row.rank < 1 ? [] : [row.rank]));
    return {
      depth: read.page.click_depth,
      rank: ranks.length === 0 ? null : Math.min(...ranks),
      citations: read.extras.citations.citations_as_of === null ? null : read.extras.citations.total,
    };
  }, [detail.data, node]);
  const tierName = useCallback(
    (position: number | null): string => tierLabel(tiers.find((tier) => tier.position === position) ?? null, untiered),
    [tiers, untiered],
  );
  /** The name of a group: a tier with its code, or a section. */
  const groupName = useCallback(
    (group: MapColourGroup): string => {
      if (colourMode === 'tier') return tierName(group.tier?.position ?? null);
      if (group.key === 'home') return t('sectionHome');
      if (group.key === 'top') return t('sectionTop');
      if (group.key === 'other') return t('sectionOther');
      return group.key;
    },
    [colourMode, t, tierName],
  );

  // The picture: the pages and links of the groups that are on. A new one (a legend switch, another colouring)
  // lays the clouds out again; the view is kept across them.
  const picture = useMemo(() => {
    if (graph === null || colour === null) return null;
    const shown = graph.nodes.filter((node) => !hidden.has(colour.keyOf(node)));
    const ids = new Set(shown.map((node) => node.id));
    const linksIn = new Map<string, number>();
    const linksOut = new Map<string, number>();
    for (const edge of graph.edges) {
      linksOut.set(edge.from, (linksOut.get(edge.from) ?? 0) + 1);
      linksIn.set(edge.to, (linksIn.get(edge.to) ?? 0) + 1);
    }
    const nodes: ClusterNode[] = shown.map((node) => ({
      id: node.id,
      in: linksIn.get(node.id) ?? 0,
      out: linksOut.get(node.id) ?? 0,
    }));
    const edges = graph.edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to));
    const styles = new Map<string, PointStyle>();
    const clusters = new Map<string, { key: string; label: string }>();
    for (const node of shown) {
      const group = colour.groupOf(node);
      styles.set(node.id, styleOfColour(group?.colour ?? { kind: 'other' }));
      clusters.set(node.id, { key: colour.keyOf(node), label: group === undefined ? '' : groupName(group) });
    }
    return {
      nodes,
      edges,
      styleOf: (id: string): PointStyle => styles.get(id) ?? { token: 'chart-other' },
      clusterOf: (id: string): { key: string; label: string } => clusters.get(id) ?? { key: '', label: '' },
      nameOf: (id: string): string => {
        const node = graph.byId.get(id);
        return node === undefined ? '' : node.name === '' ? t('home') : node.name;
      },
    };
  }, [graph, colour, hidden, groupName, t]);

  const counts = useMemo(() => (graph === null ? new Map<MapLens, number>() : problemCounts(graph)), [graph]);
  /** Pages of the map as rows of a list in the panel, most linked first; pages of a group switched off are left out. */
  const rowsOf = useCallback(
    (ids: Iterable<string>): PageRow[] => {
      if (graph === null || colour === null) return [];
      return [...ids]
        .flatMap((id) => {
          const page = graph.byId.get(id);
          return page === undefined || hidden.has(colour.keyOf(page)) ? [] : [page];
        })
        .sort((a, b) => b.degree - a.degree || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
        .map((page) => ({ id: page.id, path: page.path, colour: colour.groupOf(page)?.colour ?? { kind: 'other' } }));
    },
    [graph, colour, hidden],
  );
  const fromRows = useMemo(() => rowsOf(focus?.sources ?? []), [rowsOf, focus]);
  const toRows = useMemo(() => rowsOf(focus?.targets ?? []), [rowsOf, focus]);
  const lensRows = useMemo(
    () => (selected === null && lens !== 'none' ? rowsOf(focus?.lit ?? []) : []),
    [rowsOf, focus, selected, lens],
  );
  const chipWords = useCallback((count: number): string => t('chipMore', { count }), [t]);
  const words = useMemo(
    () => ({
      chip: chipWords,
      ribbon: (a: string, b: string, total: number, ab: number, ba: number): readonly string[] => [
        t('ribbonTotal', { a, b, count: total }),
        t('ribbonWay', { from: a, to: b, count: ab }),
        t('ribbonWay', { from: b, to: a, count: ba }),
      ],
    }),
    [chipWords, t],
  );

  // With a path started a click chooses its second page instead of selecting one
  const select = useCallback(
    (id: string | null) => {
      // A path whose first page is not on the map (a shared address, another crawl) is not shown: clicks select
      if (path !== null) {
        if (id !== null) setSearch({ mto: id });
        return;
      }
      setSearch({ mpage: id });
    },
    [path, setSearch],
  );
  const clearPath = useCallback(() => setSearch({ mfrom: null, mto: null }), [setSearch]);
  // A page chosen in the search list: with a path started it is the second page, else it is selected with its address as the search
  const pickFromSearch = useCallback(
    (id: string, address: string) => {
      if (path !== null) setSearch({ mto: id });
      else setSearch({ mq: address, mpage: id });
    },
    [path, setSearch],
  );
  const openList = useCallback(
    (side: 'left' | 'right') => setFocusList((was) => ({ side, asked: (was?.asked ?? 0) + 1 })),
    [],
  );
  const describe = useCallback(
    (id: string): string => {
      const page = graph?.byId.get(id);
      return page === undefined
        ? ''
        : t('announce', { path: page.path, linksIn: page.degree === 0 ? 0 : page.linksIn, linksOut: page.linksOut });
    },
    [graph, t],
  );

  /** Brings the lit pages into view: one page is selected, several are framed together. */
  const zoomToLit = useCallback(() => {
    if (focus === null || focus.lit === null || graph === null || colour === null) return;
    // Pages of a group switched off in the legend can match the search and are not on the map
    const onMap = [...focus.lit].filter((id) => {
      const node = graph.byId.get(id);
      return node !== undefined && !hidden.has(colour.keyOf(node));
    });
    if (onMap.length === 0) return;
    (hubs ? canvas.current : graphCanvas.current)?.frame(onMap);
    if (onMap.length === 1) select(onMap[0] ?? null);
  }, [focus, graph, colour, hidden, select, hubs]);

  const toggleFull = useCallback(() => {
    // The browser's own full screen comes on top where it is allowed; the map fills the window either way
    if (!maximised) void document.documentElement.requestFullscreen?.().catch(() => undefined);
    else if (inFullScreen()) void document.exitFullscreen().catch(() => undefined);
    setMaximised(!maximised);
  }, [maximised]);
  useEffect(() => {
    const left = (): void => {
      if (!inFullScreen()) setMaximised(false);
    };
    document.addEventListener('fullscreenchange', left);
    return () => {
      document.removeEventListener('fullscreenchange', left);
      // Leaving the tab ends full screen
      if (inFullScreen()) void document.exitFullscreen();
    };
  }, []);
  // Escape closes the help first, then leaves full screen. The canvas lets the selected page go (it holds the
  // key while the help or the page drawer is open), and any open menu or dialog takes Escape before the map does.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || context.inspect.urlId !== null) return;
      if (event.target instanceof Element && event.target.closest('[role="menu"], [role="dialog"]') !== null) return;
      if (helpOpen) setHelpOpen(false);
      else if (pathFrom !== null) clearPath();
      // The ladder has no canvas to hold the key, so the page selected is let go here
      else if (ladder && selected !== null) select(null);
      else if (selected === null && maximised && !inFullScreen()) setMaximised(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [context.inspect.urlId, helpOpen, maximised, selected, pathFrom, clearPath, ladder, select]);

  // The page's Export downloads the pages of the map
  useEffect(() => {
    if (graph === null) {
      registerExport(null);
      return undefined;
    }
    registerExport(() => {
      const header = [
        t('export.page'),
        t('export.title'),
        t('export.tier'),
        t('export.linksIn'),
        t('export.linksOut'),
        t('export.onMap'),
        t('export.sitewide'),
      ];
      const rows = graph.nodes.map((node) => [
        safeText(node.path),
        safeText(node.title),
        safeText(tierName(node.tierPosition)),
        node.linksIn,
        node.linksOut,
        t(node.degree > 0 ? 'export.linked' : 'export.unlinked'),
        node.sitewideFrom,
      ]);
      downloadBlob(csvBlob({ header, rows }), 'internal-links-map.csv');
      return Promise.resolve();
    });
    return () => registerExport(null);
  }, [graph, registerExport, tierName, t]);

  // A legend switch that takes the selected page off the map lets the page go: its card would point at nothing
  const toggleGroup = useCallback(
    (key: string) => {
      if (colour === null || graph === null) return;
      const next = new Set(hidden);
      if (!next.delete(key)) next.add(key);
      setHiddenState({ mode: colourMode, keys: next });
      const node = selected === null ? undefined : graph.byId.get(selected);
      if (node !== undefined && next.has(colour.keyOf(node))) select(null);
    },
    [colour, colourMode, graph, hidden, select, selected],
  );

  if (!crawl.linksAvailable) return <LinksDropped />;
  if (read.isError && answer === undefined) {
    return (
      <InlineError
        title={t('loadFailed')}
        reason={t('loadFailedReason')}
        errorId={null}
        onRetry={() => void read.refetch()}
        retrying={read.isFetching}
        retryLabel={common('retry')}
      />
    );
  }
  if (graph === null) return <SkeletonRows />;
  if (graph.nodes.length === 0) {
    return <EmptyState title={t('emptyTitle')} reason={t('empty')} headingLevel={3} />;
  }
  if (summary === null || colour === null || focus === null || picture === null || index === null) {
    return <SkeletonRows />;
  }

  const kind = t(drawnAuto ? 'kindAuto' : 'kindEditorial');
  const changesNote = !changesOn
    ? ''
    : changes.failed
      ? t('changesFailed')
      : changes.loading
        ? t('changesLoading')
        : overlay === undefined
          ? ''
          : !overlay.compared
            ? t('changesNone')
            : overlay.cut
              ? `${t('changesNote')} ${t('changesCut')}`
              : t('changesNote');
  const sentence = [
    t('summary', { pages: summary.pages, links: summary.links, kind }),
    summary.largest > 1 ? t('summaryLargest', { count: summary.largest }) : '',
    summary.unlinked > 0 ? t('summaryUnlinked', { count: summary.unlinked, kind }) : '',
  ]
    .filter(Boolean)
    .join(' ');
  // The address keeps only what is not the default: a search, auto-generated links, Section colour, a highlight
  const onQuery = (value: string): void => setSearch({ mq: value === '' ? null : value, mpage: null });
  const onIncludeAuto = (on: boolean): void => setSearch({ mauto: on ? '1' : null });
  const onColour = (mode: MapColourMode): void => {
    // Another colouring starts with every group on, and coming back to this one does too
    setHiddenState({ mode, keys: NO_HIDDEN });
    setSearch({ mcol: mode === 'section' ? 'section' : null });
  };
  // A highlight starts from the whole map: the page selected before is let go
  // A problem starts from the whole map: the page selected before is let go, and so is a search that would hide its pages
  const onLens = (next: MapLens): void =>
    setSearch({ mhl: next === 'none' ? null : next, mpage: null, ...(next === 'none' ? {} : { mq: null }) });
  // The Diagram by address is what an address without a view opens. A path and the changes stay behind with Hubs
  const onView = (next: MapViewId): void =>
    setSearch({
      mv: next === 'diagram' ? null : next,
      ...(next === 'hubs' ? {} : { mfrom: null, mto: null, mch: null }),
    });
  const onTree = (next: MapTreeId): void => setSearch({ mt: next === 'links' ? 'links' : null });
  // A path is drawn over the links of the Hubs view, so finding one from a tree view opens it
  const findPath = (from: string): void => setSearch({ mfrom: from, mto: null, mpage: null, mv: 'hubs' });
  const resetSettings = (): void => {
    keepGraphSettings(GRAPH_DEFAULTS);
    setSettings(GRAPH_DEFAULTS);
    forgetGraphPlaces();
    setResets((count) => count + 1);
  };
  // A click of the empty canvas lets go of the page and closes the drawer of a page, which does not cover the canvas
  const { close: closeDrawer, urlId: drawerPage } = context.inspect;
  const closeDrawerIfOpen = (): void => {
    if (drawerPage !== null) closeDrawer();
  };
  const pick = (id: string | null): void => {
    if (id === null) closeDrawerIfOpen();
    select(id);
  };
  // The problem chips stand aside while a page is in focus; a lit problem keeps them, they are its switch
  const problems =
    selected === null || lens !== 'none' ? (
      <MapProblems counts={counts} lens={lens} onToggle={(key) => onLens(lens === key ? 'none' : key)} />
    ) : null;
  const canvasLabel = t('canvas', { summary: sentence });
  const blocked = (): boolean => helpOpen || context.inspect.urlId !== null;
  const countLine = t('count', { pages: summary.pages, links: summary.links, kind, unlinked: summary.unlinked });
  // Out of a search the toolbar stays on one row: the count and what a dot means wait in the tooltip of the search box
  const tip = `${countLine}. ${t('sizeNote')}`;
  const lensOpen = node === undefined && path === null && lens !== 'none';
  // The panel docks on the right while a page, a path or a problem is open; the map and the foot stand left of it
  const panelOpen = path !== null || node !== undefined || lensOpen;

  return (
    <section
      aria-label={t('label')}
      // The maximised map sits under the page drawer (z-drawer) on purpose, so a page opened from it shows above it
      className={cn(
        'flex flex-col overflow-hidden border-border bg-surface',
        maximised ? 'fixed inset-0 z-(--z-inspector)' : 'rounded-lg border',
      )}
    >
      <MapToolbar
        query={query}
        nodes={graph.nodes}
        host={host}
        tip={tip}
        found={focus.searching ? t('found', { count: focus.lit?.size ?? 0, total: graph.nodes.length }) : ''}
        view={view}
        tree={treeId}
        lens={lens}
        maximised={maximised}
        onQuery={onQuery}
        onPick={pickFromSearch}
        onEnter={zoomToLit}
        onView={onView}
        onTree={onTree}
        onLens={onLens}
        onToggleFull={toggleFull}
        settings={
          <MapSettings
            view={view}
            includeAuto={includeAuto}
            onIncludeAuto={onIncludeAuto}
            colour={colourMode}
            onColour={onColour}
            spokes={spokes}
            onSpokes={(on) => setSearch({ mgl: on ? null : '0' })}
            allLinks={allLinks}
            onAllLinks={setAllLinks}
            changes={changesOn}
            onChanges={(on) => setSearch({ mch: on ? '1' : null })}
            graph={settings}
            deepest={deepest}
            onGraph={changeSettings}
            onReset={resetSettings}
          />
        }
      />
      {graph.truncated ? (
        <Banner
          tone="info"
          placement="region"
          message={t('truncated', { shown: graph.nodes.length, total: graph.pagesTotal })}
        />
      ) : null}
      <div
        // Every canvas follows the theme of the app: the stage never sets one of its own
        className={cn('relative isolate min-h-0 bg-surface-subtle', maximised && 'flex-1')}
        // The map is as tall as the room under the page's header, and never shorter than 32 rem
        style={maximised ? undefined : { height: 'max(32rem, calc(100dvh - 15rem))' }}
      >
        {layout !== null && trees !== null ? (
          <GraphStage
            // Another crawl, or a reset, starts with nothing folded, no branch alone and no links lit
            key={`${String(crawl.run)}|${String(resets)}`}
            canvasRef={graphCanvas}
            dataKey={String(crawl.run)}
            graph={graph}
            treeId={trees.id}
            tree={trees}
            folders={trees.folders}
            layout={layout}
            settings={settings}
            index={index}
            styleOf={picture.styleOf}
            nameOf={picture.nameOf}
            focus={focus}
            select={pick}
            panelOpen={panelOpen}
            host={host}
            label={canvasLabel}
            describe={describe}
            blocked={blocked}
            onMore={openList}
            onDetails={context.inspect.open}
            onJourney={context.openJourney}
            legend={colour.list.map((group) => ({ key: group.key, label: groupName(group), colour: group.colour }))}
            top={problems}
            helpOpen={helpOpen}
            helpId={HELP_ID}
            onToggleHelp={() => setHelpOpen((on) => !on)}
          />
        ) : null}
        {ladder ? (
          <ClickPathsStage
            graph={graph}
            selected={selected}
            colourOf={(page) => colour.groupOf(page)?.colour ?? { kind: 'other' }}
            legend={colour.list.map((group) => ({ key: group.key, label: groupName(group), colour: group.colour }))}
            panelOpen={panelOpen}
            label={canvasLabel}
            onSelect={pick}
            onBackgroundClick={closeDrawerIfOpen}
          />
        ) : null}
        {hubs ? (
          <>
            <LinkMapCanvas
              ref={canvas}
              nodes={picture.nodes}
              edges={picture.edges}
              styleOf={picture.styleOf}
              clusterOf={picture.clusterOf}
              nameOf={picture.nameOf}
              focus={focus}
              weights={weights}
              rings={rings}
              route={path?.route ?? null}
              added={overlay?.added}
              lost={overlay?.lost}
              describe={describe}
              spokes={spokes}
              allLinks={allLinks}
              panelRoom={panelOpen ? MAP_PANEL : 0}
              words={words}
              onMore={openList}
              onPress={() => setPressed(true)}
              reducedMotion={prefersReducedMotion()}
              label={canvasLabel}
              viewKey={`${String(crawl.run)}|${colourMode}`}
              onSelect={pick}
              blocked={blocked}
            />
            <div
              className="absolute top-3 left-3 z-(--z-pinned-cell) flex flex-col items-start gap-2"
              style={{ maxWidth: panelOpen ? `calc(100% - ${String(MAP_PANEL)}px - 1.5rem)` : 'calc(100% - 1.5rem)' }}
            >
              {problems}
            </div>
            <MapHint dismissed={pressed || helpOpen} panelOpen={panelOpen} />
          </>
        ) : null}
        {path !== null ? (
          <MapPathCard
            from={graph.byId.get(path.from)?.path ?? ''}
            to={path.to === null ? null : (graph.byId.get(path.to)?.path ?? null)}
            steps={path.steps?.map((id) => ({ id, path: graph.byId.get(id)?.path ?? '' })) ?? null}
            none={path.none}
            kind={kind}
            onClear={clearPath}
          />
        ) : node !== undefined ? (
          <MapPagePanel
            node={node}
            host={host}
            tier={tierName(node.tierPosition)}
            colour={colour.groupOf(node)?.colour ?? { kind: 'other' }}
            facts={facts}
            from={fromRows}
            to={toRows}
            fromTotal={focus.sources.size}
            toTotal={focus.targets.size}
            focusList={focusList}
            onClose={() => select(null)}
            onDetails={() => context.inspect.open(node.id)}
            onJourney={() => context.openJourney(node.id)}
            onFindPath={() => findPath(node.id)}
            onPick={select}
          />
        ) : lensOpen ? (
          <MapLensPanel
            key={lens}
            title={t(LENS_NAME[lens])}
            total={focus.lit?.size ?? 0}
            rows={lensRows}
            onClose={() => onLens('none')}
            onPick={select}
          />
        ) : null}
        {helpOpen && !ladder ? <MapHelp id={HELP_ID} tree={layout !== null} /> : null}
        {hubs ? (
          <MapFoot
            mode={colourMode}
            groups={colour.list}
            hidden={hidden}
            groupName={groupName}
            onToggle={toggleGroup}
            panelOpen={panelOpen}
            changesNote={changesNote}
            onZoomOut={() => canvas.current?.zoomBy(1 / 1.4)}
            onZoomIn={() => canvas.current?.zoomBy(1.4)}
            onFit={() => canvas.current?.fit()}
            onSave={() => canvas.current?.save(HUBS_IMAGE)}
            helpOpen={helpOpen}
            helpId={HELP_ID}
            onToggleHelp={() => setHelpOpen((on) => !on)}
          />
        ) : null}
      </div>
    </section>
  );
}
