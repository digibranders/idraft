'use client';

import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleHelp,
  Download,
  Globe,
  Maximize2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react';

import { MapSwatch } from './map-swatch';
import type { PointStyle } from '@/components/app/link-map/draw-map';
import {
  LinkGraphCanvas,
  type GraphMenuAt,
  type LinkGraphCanvasHandle,
} from '@/components/app/link-map/link-graph-canvas';
import { MAP_PANEL, MAP_TOP } from '@/components/app/link-map/map-room';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { Menu, type MenuItemDef } from '@/components/ui/menu';
import { toast } from '@/components/ui/toast';
import { Tooltip } from '@/components/ui/tooltip';
import { prefersReducedMotion } from '@/lib/charts/rich-style';
import { copyText } from '@/lib/dom/clipboard';
import { formatInteger } from '@/lib/format';
import { FOLDER, SITE, UNREACHED, visible, type GraphTree } from '@/lib/internal-links/graph-tree';
import {
  bigBranches,
  overlayLight,
  scopeFor,
  type GraphLayout,
  type GraphOverlay,
  type GraphSettings,
  type LinkIndex,
  type MapTreeId,
} from '@/lib/internal-links/graph-view';
import type { MapFocus } from '@/lib/internal-links/map-focus';
import type { MapColour, MapGraph } from '@/lib/internal-links/map-graph';
import { cn } from '@/lib/utils';

export interface GraphLegendItem {
  key: string;
  label: string;
  colour: MapColour;
}

export interface GraphStageProps {
  /** The crawl in view. */
  dataKey: string;
  graph: MapGraph;
  treeId: MapTreeId;
  tree: GraphTree;
  /** The address of every node of the tree that is no page. */
  folders: ReadonlyMap<string, string>;
  layout: GraphLayout;
  settings: GraphSettings;
  index: LinkIndex;
  /** Stable functions: a new one is a new picture. */
  styleOf: (id: string) => PointStyle;
  nameOf: (id: string) => string;
  focus: MapFocus;
  select: (id: string | null) => void;
  panelOpen: boolean;
  host: string;
  label: string;
  describe: (id: string) => string;
  blocked: () => boolean;
  onMore: (side: 'left' | 'right') => void;
  onDetails: (id: string) => void;
  onJourney: (id: string) => void;
  legend: readonly GraphLegendItem[];
  /** What stands on top of the canvas before the stage's own rows: the problem chips. */
  top: ReactNode;
  helpOpen: boolean;
  helpId: string;
  onToggleHelp: () => void;
  canvasRef: Ref<LinkGraphCanvasHandle>;
}

interface Nav {
  stack: readonly (string | null)[];
  at: number;
}

const WHOLE: Nav = { stack: [null], at: 0 };
const NO_FOLDS: ReadonlySet<string> = new Set();
const FLOAT = 'rounded-md border border-border bg-surface-elevated shadow-popover';

const isPage = (id: string): boolean => !id.startsWith('~');

/** The focusable group of the canvas, which the keys move on. */
const HOST = '[role="group"][tabindex="0"]';

/** A mark of the legend that is no tier or section: a hollow dot, with a dashed rim or the amber rim of a fold. */
function Mark({ dashed = false, folded = false }: { dashed?: boolean; folded?: boolean }): ReactElement {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block size-2.5 shrink-0 rounded-full border bg-surface',
        dashed && 'border-dashed',
        folded ? 'border-warning-solid' : 'border-border-strong',
      )}
    />
  );
}

/**
 * A tree view of the Link map on its stage: the canvas, the branch in view, the menu of a page and the foot with
 * the zoom, the key and the count. What is folded, which branch is shown alone and which links a menu lit belong
 * to this crawl and are forgotten with it.
 */
export function GraphStage(props: GraphStageProps): ReactElement {
  const t = useTranslations('internalLinks.map');
  const controls = useTranslations('linkCanvas.controls');
  const common = useTranslations('common');
  const { tree, treeId, layout, settings, index, focus, select, graph, folders, host, canvasRef } = props;
  const stage = useRef<HTMLDivElement>(null);
  const [navs, setNavs] = useState<Partial<Record<MapTreeId, Nav>>>({});
  const [folds, setFolds] = useState<Readonly<Record<string, ReadonlySet<string>>>>({});
  const [overlay, setOverlay] = useState<GraphOverlay | null>(null);
  const [menu, setMenu] = useState<GraphMenuAt | null>(null);
  const [zoom, setZoom] = useState(100);
  // The strip on the foot of the canvas (zoom, legend, count) folds away to give the map its whole height
  const [footOpen, setFootOpen] = useState(true);

  const nav = navs[treeId] ?? WHOLE;
  const asked = nav.stack[nav.at] ?? null;
  // The tree has its own folds, because it starts with its big branches folded
  const foldKey = `${treeId}|${layout === 'tree' ? 'tree' : 'flat'}`;
  const big = useMemo(() => bigBranches(tree), [tree]);
  const folded = folds[foldKey] ?? (layout === 'tree' ? big : NO_FOLDS);

  // A page chosen where it is out of sight (the search box, a list) is brought into view once: `reveal` opens the
  // way to it until the reader folds or shows a branch again. A selection alone is no new picture.
  const [reveal, setReveal] = useState<string | null>(null);
  const [seen, setSeen] = useState('');
  const scope = useMemo(
    () => scopeFor(tree, { root: asked, collapsed: folded, level: settings.level }, reveal),
    [tree, asked, folded, settings.level, reveal],
  );
  const { root } = scope;
  const shown = useMemo(() => visible(tree, scope), [tree, scope]);
  const shownIds = useMemo(() => new Set(shown.ids), [shown]);
  // Another selection, or the same one in another tree or layout (a tree starts with its big branches folded)
  const asking = `${foldKey}|${focus.selected ?? ''}`;
  if (asking !== seen) {
    setSeen(asking);
    if (focus.selected !== null && !shownIds.has(focus.selected) && tree.parent.has(focus.selected)) {
      setReveal(focus.selected);
    }
  }
  const light = useMemo(
    () => (overlay === null || !shownIds.has(overlay.id) ? null : overlayLight(tree, shownIds, index, overlay)),
    [overlay, shownIds, tree, index],
  );
  // Links are lit only while the node they were lit for is in view
  const lit = light !== null;

  const go = useCallback(
    (to: Nav) => {
      setOverlay(null);
      setReveal(null);
      setNavs((was) => ({ ...was, [treeId]: to }));
    },
    [treeId],
  );
  const goTo = useCallback(
    (id: string | null) => {
      const stack = [...nav.stack.slice(0, nav.at + 1), id];
      go({ stack, at: stack.length - 1 });
      // A branch shown alone is the whole picture: a page selected outside it would have nowhere to stand
      if (id !== null && focus.selected !== null) select(null);
    },
    [go, nav, focus.selected, select],
  );
  const setFolded = useCallback(
    (next: ReadonlySet<string>) => {
      // The reader's fold wins over a page brought into view before it
      setReveal(null);
      setFolds((was) => ({ ...was, [foldKey]: next }));
    },
    [foldKey],
  );
  const toggleFold = useCallback(
    (id: string) => {
      const next = new Set(folded);
      if (!next.delete(id)) next.add(id);
      setFolded(next);
    },
    [folded, setFolded],
  );
  // A click on a page lets the lit links go; a click on the background lets them go first, then the page
  const pick = useCallback(
    (id: string | null) => {
      if (lit) {
        setOverlay(null);
        if (id === null) return;
      }
      select(id);
    },
    [lit, select],
  );
  const lightUp = (id: string, dir: 'in' | 'out', branch: boolean): void => {
    setOverlay({ id, dir, branch });
    if (focus.selected !== null) select(null);
  };

  // Escape lets go in order: the lit links, the selected page, the branch shown alone. The tab's own Escape (the
  // key, full screen) comes after, so this one listens first and marks what it took.
  const { blocked } = props;
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || blocked()) return;
      const { target } = event;
      if (target instanceof Element && target.closest('[role="menu"], [role="dialog"], [role="listbox"]') !== null)
        return;
      // Escape in a field (the search box, the filter of a list) belongs to that field
      if (target instanceof HTMLElement && target.matches('input, textarea, select')) return;
      if (lit) setOverlay(null);
      else if (focus.selected !== null) select(null);
      else if (root !== null) goTo(null);
      else return;
      event.preventDefault();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [blocked, lit, focus.selected, root, select, goTo]);

  const pathOf = useCallback((id: string): string => graph.byId.get(id)?.path ?? '', [graph]);
  const kidsOf = (id: string): number => (tree.children.get(id) ?? []).length;
  const facts = useCallback(
    (id: string): string => {
      const under = (tree.children.get(id) ?? []).length;
      if (id === UNREACHED) return t('factsUnreached', { count: under });
      if (!isPage(id)) return t('factsSection', { count: under });
      const depth = tree.depth.get(id) ?? 0;
      const links = t('factsLinks', {
        linksIn: index.linksIn.get(id)?.size ?? 0,
        linksOut: index.linksOut.get(id)?.size ?? 0,
      });
      if (id === graph.homeId) return `${t('home')}, ${links}`;
      if (treeId === 'address') return `${t('factsLevel', { level: depth })}, ${links}`;
      const reach = tree.parent.get(id) === UNREACHED ? t('graphUnreached') : t('factsClicks', { count: depth });
      return `${reach}, ${links}`;
    },
    [tree, index, graph.homeId, treeId, t],
  );
  const words = useMemo(
    () => ({
      chip: (count: number): string => t('chipMore', { count }),
      outside: (count: number): string => t('graphOutside', { count }),
      facts,
      site: host,
      unreached: t('graphUnreached'),
    }),
    [facts, host, t],
  );
  // What the canvas draws with: only what it reads, so a change of the levels or the canvas tone is no new object
  const options = useMemo(
    () => ({
      size: settings.size,
      dot: settings.dot,
      length: settings.length,
      opacity: settings.opacity,
      width: settings.width,
      names: settings.names,
      fix: settings.fix,
      orient: settings.orient,
      match: settings.match,
    }),
    [
      settings.size,
      settings.dot,
      settings.length,
      settings.opacity,
      settings.width,
      settings.names,
      settings.fix,
      settings.orient,
      settings.match,
    ],
  );

  /** The name of a node as the crumb and the chip write it: its address, or what it is. */
  const whereOf = (id: string): string => {
    if (id === UNREACHED) return t('graphUnreached');
    if (id === SITE) return host;
    return id.startsWith(FOLDER) ? (folders.get(id) ?? '') : pathOf(id);
  };

  const copy = (id: string): void => {
    void copyText(`https://${host}${pathOf(id)}`).then((done) =>
      toast(done ? { type: 'success', title: t('addressCopied') } : { type: 'error', title: common('copy.failed') }),
    );
  };
  // The canvas is reached by the foot and the menu here and by the caller (the search frames pages). Its handle is
  // state, not a ref: the items of the menu are built while rendering and must not read a ref then
  const [canvas, setCanvas] = useState<LinkGraphCanvasHandle | null>(null);
  const fit = (): void => canvas?.fit();
  const menuItems = (): MenuItemDef[] => {
    const id = menu?.id ?? null;
    const items: MenuItemDef[] = [];
    const add = (key: string, label: string, onSelect: () => void): void => {
      items.push({ id: key, label, onSelect });
    };
    if (id === null) {
      add('fit', controls('fit'), fit);
      if (root !== null) add('whole', t('showWhole'), () => goTo(null));
      if (folded.size > 0) add('unfold', t('unfoldAll'), () => setFolded(NO_FOLDS));
      if (lit) add('letGo', t('lensPanelClose'), () => setOverlay(null));
      return items;
    }
    const under = kidsOf(id);
    if (under > 0 && id !== root) add('alone', t('branchAlone'), () => goTo(id));
    if (under > 0 && id !== root) add('fold', t(folded.has(id) ? 'unfold' : 'fold'), () => toggleFold(id));
    if (isPage(id)) {
      add('in', t('showLinksIn'), () => lightUp(id, 'in', false));
      add('out', t('showLinksOut'), () => lightUp(id, 'out', false));
    }
    if (under > 0) {
      add('branchIn', t('showBranchIn'), () => lightUp(id, 'in', true));
      add('branchOut', t('showBranchOut'), () => lightUp(id, 'out', true));
    }
    if (isPage(id)) {
      add('details', t('details'), () => props.onDetails(id));
      add('journey', t('openJourney'), () => props.onJourney(id));
      add('copy', t('copyAddress'), () => copy(id));
    }
    return items;
  };

  // The caller's handle passes every call on
  useImperativeHandle(
    canvasRef,
    () => ({
      zoomBy: (factor) => canvas?.zoomBy(factor),
      fit: () => canvas?.fit(),
      frame: (ids) => canvas?.frame(ids),
      save: (fileName) => canvas?.save(fileName),
      screenOf: (id) => canvas?.screenOf(id) ?? null,
    }),
    [canvas],
  );
  const graphHost = (): HTMLElement | null => stage.current?.querySelector<HTMLElement>(HOST) ?? null;
  const save = (): void => canvas?.save(`link-map-${treeId}-${layout}.png`);

  const pagesShown = shown.ids.filter(isPage).length;
  const room = props.panelOpen ? `calc(100% - ${String(MAP_PANEL)}px - 1.5rem)` : 'calc(100% - 1.5rem)';
  const hasSections = shown.ids.some((id) => id.startsWith(FOLDER) || id === SITE);
  const branched = nav.stack.length > 1;
  const rows = (branched ? 1 : 0) + (light === null ? 0 : 1);

  return (
    <div ref={stage} className="absolute inset-0">
      <LinkGraphCanvas
        ref={setCanvas}
        dataKey={props.dataKey}
        treeKey={treeId}
        tree={tree}
        shown={shown}
        folders={folders}
        layout={layout}
        options={options}
        colourBy={settings.byLevel ? 'depth' : 'group'}
        styleOf={props.styleOf}
        nameOf={props.nameOf}
        pathOf={pathOf}
        linksIn={index.linksIn}
        linksOut={index.linksOut}
        focus={focus}
        light={light}
        panelRoom={props.panelOpen ? MAP_PANEL : 0}
        topRoom={MAP_TOP + rows * 36}
        words={words}
        describe={props.describe}
        label={props.label}
        reducedMotion={prefersReducedMotion()}
        blocked={() => blocked() || menu !== null}
        onSelect={pick}
        onMore={props.onMore}
        onFold={toggleFold}
        onMenu={setMenu}
        onZoom={setZoom}
      />
      <div
        className="absolute top-3 left-3 z-(--z-pinned-cell) flex flex-col items-start gap-2"
        style={{ maxWidth: room }}
      >
        {props.top}
        {branched ? (
          <div role="group" aria-label={t('branchLabel')} className="flex max-w-full items-center gap-2">
            <div className={cn('flex items-center gap-0.5 p-0.5', FLOAT)}>
              <IconButton
                icon={ChevronLeft}
                label={t('branchBack')}
                disabled={nav.at === 0}
                onClick={() => go({ ...nav, at: nav.at - 1 })}
              />
              <IconButton
                icon={ChevronRight}
                label={t('branchForward')}
                disabled={nav.at >= nav.stack.length - 1}
                onClick={() => go({ ...nav, at: nav.at + 1 })}
              />
            </div>
            <div
              className={cn(
                'flex h-control-sm min-w-0 items-center gap-1.5 pr-0.5 pl-2 type-meta text-foreground-secondary',
                FLOAT,
              )}
            >
              <Icon icon={Globe} size="sm" className="shrink-0 text-foreground-tertiary" />
              <span className="min-w-0 truncate">
                {host}
                {root === null || root === SITE ? null : (
                  <span className="type-body-strong text-foreground">
                    {root === UNREACHED ? `, ${t('graphUnreached')}` : whereOf(root)}
                  </span>
                )}
              </span>
              {root === null ? (
                <span className="pr-1.5" />
              ) : (
                <IconButton icon={X} label={t('showWhole')} size="icon-xs" onClick={() => goTo(null)} />
              )}
            </div>
          </div>
        ) : null}
        {light === null || overlay === null ? null : (
          <div className={cn('flex h-control-sm max-w-full items-center gap-1.5 pr-0.5 pl-2 type-meta', FLOAT)}>
            <span role="status" className="min-w-0 truncate text-foreground">
              {t(
                overlay.branch
                  ? overlay.dir === 'in'
                    ? 'litBranchIn'
                    : 'litBranchOut'
                  : overlay.dir === 'in'
                    ? 'litIn'
                    : 'litOut',
                { where: whereOf(overlay.id), count: light.others },
              )}
            </span>
            <IconButton icon={X} label={t('lensPanelClose')} size="icon-xs" onClick={() => setOverlay(null)} />
          </div>
        )}
      </div>
      <Menu
        open={menu !== null}
        onOpenChange={(open) => {
          if (!open) setMenu(null);
        }}
        // Focus goes back to the graph, which the keys move on, not to the mark the menu hangs from
        finalFocus={graphHost}
        trigger={
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            className="pointer-events-none absolute size-px opacity-0"
            style={{ left: menu?.x ?? 0, top: menu?.y ?? 0 }}
          />
        }
        items={menu === null ? [] : menuItems()}
      />
      <div
        className={cn('absolute bottom-3 left-3 flex items-center gap-3 p-0.5', footOpen && 'pr-3', FLOAT)}
        style={footOpen ? { width: room } : undefined}
      >
        <IconButton
          icon={footOpen ? ChevronDown : ChevronUp}
          label={footOpen ? t('footHide') : t('footShow')}
          aria-expanded={footOpen}
          onClick={() => setFootOpen((open) => !open)}
        />
        {footOpen ? (
          <>
            <div role="group" aria-label={t('viewLabel')} className="flex shrink-0 items-center gap-0.5">
              <IconButton icon={ZoomOut} label={controls('zoomOut')} onClick={() => canvas?.zoomBy(1 / 1.4)} />
              <Tooltip content={controls('fit')} purpose="description">
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-12 px-0 num text-foreground-secondary"
                  aria-label={t('zoomNow', { percent: zoom })}
                  onClick={fit}
                >
                  {controls('percent', { percent: zoom })}
                </Button>
              </Tooltip>
              <IconButton icon={ZoomIn} label={controls('zoomIn')} onClick={() => canvas?.zoomBy(1.4)} />
              <IconButton icon={Maximize2} label={controls('fit')} onClick={fit} />
              <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-border" />
              <IconButton icon={Download} label={t('saveImage')} onClick={save} />
              <IconButton
                icon={CircleHelp}
                label={t('help')}
                aria-expanded={props.helpOpen}
                aria-controls={props.helpOpen ? props.helpId : undefined}
                onClick={props.onToggleHelp}
              />
            </div>
            <ul
              aria-label={t('legend')}
              // One line: an item that does not fit wraps to a second line, which is out of sight, so no name is cut
              className="flex h-7 min-w-0 flex-1 flex-wrap gap-x-3 overflow-hidden type-meta text-foreground-secondary"
            >
              {settings.byLevel ? (
                <li className="flex h-7 items-center gap-1.5 whitespace-nowrap">
                  <span aria-hidden="true" className="flex items-center gap-0.5">
                    <span className="inline-block size-2.5 rounded-full bg-chart-1" />
                    <span className="inline-block size-2.5 rounded-full bg-chart-1 opacity-60" />
                    <span className="inline-block size-2.5 rounded-full bg-chart-1 opacity-30" />
                  </span>
                  {t('legendLevel')}
                </li>
              ) : (
                props.legend.map((group) => (
                  <li key={group.key} className="flex h-7 items-center gap-1.5 whitespace-nowrap">
                    <MapSwatch colour={group.colour} />
                    {group.label}
                  </li>
                ))
              )}
              {hasSections ? (
                <li className="flex h-7 items-center gap-1.5 whitespace-nowrap">
                  <Mark />
                  {t('legendSection')}
                </li>
              ) : null}
              {shownIds.has(UNREACHED) ? (
                <li className="flex h-7 items-center gap-1.5 whitespace-nowrap">
                  <Mark dashed />
                  {t('graphUnreached')}
                </li>
              ) : null}
              {shown.hidden.size > 0 ? (
                <li className="flex h-7 items-center gap-1.5 whitespace-nowrap">
                  <Mark folded />
                  {t('legendFolded')}
                </li>
              ) : null}
            </ul>
            <p role="status" className="shrink-0 type-meta text-foreground-secondary">
              {t('graphCount', { shown: formatInteger(pagesShown), total: formatInteger(graph.nodes.length) })}
            </p>
          </>
        ) : null}
      </div>
    </div>
  );
}
