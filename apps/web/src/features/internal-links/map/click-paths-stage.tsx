'use client';

import {
  Check,
  ChevronRight,
  CircleHelp,
  Columns3,
  Copy,
  Download,
  Map as MapIcon,
  Maximize2,
  Rows3,
  Target,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
} from 'react';

import { MapSwatch } from './map-swatch';
import { savePathsImage } from './path-image';
import { CanvasViewport, reducedMotion } from '@/components/app/link-canvas/canvas-viewport';
import { Minimap } from '@/components/app/link-canvas/minimap';
import { MAP_PANEL } from '@/components/app/link-map/map-room';
import { EmptyState } from '@/components/app/status/empty-state';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import {
  MAX_SCALE,
  MIN_SCALE,
  centerOn,
  firstView,
  fitView,
  revealMinimum,
  stepZoom,
  unionOf,
  zoomAt,
  type Size,
  type View,
} from '@/lib/internal-links/canvas-view';
import { pathRows, shortestChain, validChain, type PathRow } from '@/lib/internal-links/click-paths';
import { linkIndex, type LinkIndex } from '@/lib/internal-links/graph-view';
import type { Box } from '@/lib/internal-links/journey-geometry';
import type { MapColour, MapGraph, MapNode } from '@/lib/internal-links/map-graph';
import {
  edgeCurve,
  layoutPaths,
  neighboursOf,
  NODE_HEIGHT,
  NODE_WIDTH,
  MORE_ID,
  pathKey,
  type PathDirection,
} from '@/lib/internal-links/path-layout';
import { cn } from '@/lib/utils';

export interface ClickPathsLegendItem {
  key: string;
  label: string;
  colour: MapColour;
}

export interface ClickPathsStageProps {
  graph: MapGraph;
  /** The page selected in the panel and the address; the chain of clicks ends at it. */
  selected: string | null;
  colourOf: (node: MapNode) => MapColour;
  legend: readonly ClickPathsLegendItem[];
  /** The panel is docked on the right, so the canvas stands left of it. */
  panelOpen: boolean;
  label: string;
  onSelect: (id: string | null) => void;
  /** A click of the empty canvas: the page closes the drawer of a page with it. */
  onBackgroundClick?: (() => void) | undefined;
}

interface Moved {
  dx: number;
  dy: number;
}

/** Used before the region has been measured (and where there is no layout, as in tests). */
const UNMEASURED: Size = { width: 800, height: 520 };
/** A card must travel this far (screen pixels) before a press becomes a drag, so a click never moves it. */
const DRAG_START = 4;

const shift = (box: Box, by: Moved | undefined): Box =>
  by === undefined ? box : { ...box, left: box.left + by.dx, top: box.top + by.dy };

/**
 * The Click paths view: a canvas of rows of pages, one click apart. The first row is the home page; the pages of the
 * next row are the ones the chosen page links to. A page chosen in the search box or a list gets the fewest clicks that
 * lead to it, a page clicked here extends the path it was clicked on. The canvas pans, zooms and shows a map; cards can
 * be moved, the ladder can stand down or across, and the path can be copied.
 */
export function ClickPathsStage(props: ClickPathsStageProps): ReactElement {
  const t = useTranslations('internalLinks.map');
  const controls = useTranslations('linkCanvas.controls');
  const { graph, selected } = props;
  const home = graph.homeId;
  const index: LinkIndex = useMemo(
    () =>
      linkIndex(
        graph.nodes.map((page) => page.id),
        graph.edges,
      ),
    [graph],
  );
  // What was clicked here, kept while the page selected is the last of it
  const [clicked, setClicked] = useState<readonly string[]>([]);

  const route = useMemo((): { chain: string[]; unreachable: boolean } => {
    if (home === null) return { chain: [], unreachable: false };
    if (selected === null || selected === home) return { chain: [home], unreachable: false };
    if (clicked.at(-1) === selected && clicked[0] === home && validChain(index, clicked)) {
      return { chain: [...clicked], unreachable: false };
    }
    const found = shortestChain(index, home, selected);
    return { chain: found ?? [home], unreachable: found === null };
  }, [home, selected, clicked, index]);

  const rows = useMemo(
    () => pathRows({ index, chain: route.chain, weight: (id) => graph.byId.get(id)?.linksIn ?? 0 }),
    [index, route.chain, graph.byId],
  );

  const [direction, setDirection] = useState<PathDirection>('down');
  const [moved, setMoved] = useState<ReadonlyMap<string, Moved>>(new Map());
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const [size, setSize] = useState<Size | null>(null);
  const [map, setMap] = useState(true);
  const [help, setHelp] = useState(false);
  const [lit, setLit] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const room = useRef<HTMLDivElement>(null);
  const places = useRef(new Map<string, HTMLElement>());
  const helpId = useId();
  const arrowId = useId();
  const sized = size ?? UNMEASURED;

  const layout = useMemo(() => layoutPaths(rows, direction), [rows, direction]);
  const boxOf = (key: string): Box | undefined => {
    const box = layout.boxes.get(key);
    return box === undefined ? undefined : shift(box, moved.get(key));
  };
  const cards = [...layout.boxes.keys()].flatMap((key) => {
    const box = boxOf(key);
    return box === undefined ? [] : [{ key, ...box }];
  });
  const content = unionOf([
    ...cards,
    ...layout.labels.map((l) => ({ left: l.left, top: l.top, width: 80, height: 20 })),
  ]);

  const empty = home === null || rows.length === 0;
  // The room is measured once it is on screen, so a crawl that gets its home page later is watched too
  useLayoutEffect(() => {
    const node = room.current;
    if (node === null) return undefined;
    const measure = (): void => {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) setSize({ width: rect.width, height: rect.height });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(measure);
    watch.observe(node);
    return () => watch.disconnect();
  }, [empty]);

  // The view follows the path: the first view and a change of direction show everything, and a longer or other path
  // brings its last row into sight with the least pan
  const last = rows.at(-1);
  const tip = rows.length >= 2 ? rows[rows.length - 2] : undefined;
  const tipKey = tip?.picked === null || tip === undefined ? null : pathKey(tip.step, tip.picked);
  const follow = `${direction}|${route.chain.join('>')}`;
  // Set while rendering (not in an effect), so the first frame of a new path already shows it
  const [followed, setFollowed] = useState<string | null>(null);
  if (!empty && size !== null && followed !== follow) {
    setFollowed(follow);
    if (followed === null || !followed.startsWith(`${direction}|`)) {
      // Everything when that stays readable, else the chosen page and its row
      const here = boxOf(pathKey(route.chain.length - 1, route.chain.at(-1) ?? home));
      const next = last?.ids[0] === undefined ? undefined : boxOf(pathKey(last.step, last.ids[0]));
      // Centred across on the chosen page and down on its row, so a wide row runs off both sides evenly
      const focus: Box =
        here === undefined
          ? content
          : { ...here, height: Math.max(here.height, (next === undefined ? 0 : next.top + next.height) - here.top) };
      setView(firstView(content, focus, size));
    } else {
      const around = [tipKey, ...(last?.ids.map((id) => pathKey(last.step, id)) ?? [])].flatMap((key) => {
        const box = key === null ? undefined : boxOf(key);
        return box === undefined ? [] : [box];
      });
      if (around.length > 0) setView(revealMinimum(view, unionOf(around), size));
    }
  }

  // What was clicked here lasts until the page selected becomes another one: a page chosen in the panel after that
  // gets the fewest clicks, not the old path
  const landed = useRef(false);
  useEffect(() => {
    const tail = clicked.at(-1);
    if (tail === undefined) {
      landed.current = false;
    } else if (selected === tail) {
      landed.current = true;
    } else if (landed.current) {
      landed.current = false;
      setClicked([]);
    }
  }, [clicked, selected]);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (home === null || rows.length === 0) {
    return <EmptyState title={t('pathsNoHomeTitle')} reason={t('pathsNoHome')} headingLevel={3} />;
  }

  const click = (step: number, id: string): void => {
    landed.current = false;
    setClicked([...route.chain.slice(0, step), id]);
    props.onSelect(id);
  };
  const chosen = route.chain.at(-1) ?? home;
  const chosenNode = graph.byId.get(chosen);
  const chosenKey = pathKey(route.chain.length - 1, chosen);
  const nearby = lit === null ? null : neighboursOf(layout.edges, lit);
  const nameOf = (node: MapNode): string => (node.name === '' ? t('home') : node.name);

  const centreOnChosen = (): void => {
    const box = boxOf(chosenKey);
    if (box !== undefined) setView((now) => centerOn(now, box, sized));
  };
  const copyPath = (): void => {
    const text = route.chain.map((id) => graph.byId.get(id)?.path ?? '').join(' > ');
    void navigator.clipboard?.writeText(text).then(() => setCopied(true));
  };

  // The whole ladder as one picture, cards where they stand now, not only what is on screen
  const saveImage = (): void => {
    const cards = rows.flatMap((row) =>
      row.ids.flatMap((id) => {
        const node = graph.byId.get(id);
        const box = boxOf(pathKey(row.step, id));
        if (node === undefined || box === undefined) return [];
        return [
          {
            box,
            name: nameOf(node),
            path: node.path,
            linksIn: node.linksIn,
            picked: id === row.picked,
            colour: props.colourOf(node),
          },
        ];
      }),
    );
    const mores = rows.flatMap((row) => {
      const box = boxOf(pathKey(row.step, MORE_ID));
      return row.more > 0 && box !== undefined ? [{ box, text: t('pathsMore', { count: row.more }) }] : [];
    });
    const edges = layout.edges.flatMap((edge) => {
      const from = boxOf(edge.from);
      const to = boxOf(edge.to);
      return from === undefined || to === undefined ? [] : [{ edge, from, to }];
    });
    const labels = layout.labels.map((label) => ({
      label,
      text: label.step === 0 ? t('pathsStart') : t('pathsStep', { count: label.step }),
    }));
    savePathsImage({ cards, mores, edges, labels, direction }, 'link-map-click-paths.png');
  };

  /** Arrow keys walk the ladder: along a row, and one click on or back. */
  const walk = (event: KeyboardEvent<HTMLButtonElement>, step: number, id: string): void => {
    const down = direction === 'down';
    const along = down ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    const onward = down ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    const row: PathRow | undefined = rows[step];
    let target: string | undefined;
    const at = row?.ids.indexOf(id) ?? -1;
    if (event.key === along[0])
      target = row?.ids[at - 1] === undefined ? undefined : pathKey(step, row.ids[at - 1] ?? '');
    else if (event.key === along[1])
      target = row?.ids[at + 1] === undefined ? undefined : pathKey(step, row.ids[at + 1] ?? '');
    else if (event.key === onward[0]) {
      const before = rows[step - 1];
      target = before?.picked == null ? undefined : pathKey(before.step, before.picked);
    } else if (event.key === onward[1]) {
      const after = rows[step + 1];
      const first = after?.picked ?? after?.ids[0];
      target = after === undefined || first === undefined ? undefined : pathKey(after.step, first);
    } else return;
    event.preventDefault();
    if (target !== undefined) places.current.get(target)?.focus();
  };

  const grab = (event: PointerEvent<HTMLLIElement>, key: string): void => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const start = { x: event.clientX, y: event.clientY };
    const from = moved.get(key) ?? { dx: 0, dy: 0 };
    const card = event.currentTarget;
    let travelled = false;
    const onMove = (next: globalThis.PointerEvent): void => {
      const dx = next.clientX - start.x;
      const dy = next.clientY - start.y;
      if (!travelled && Math.hypot(dx, dy) < DRAG_START) return;
      travelled = true;
      setMoved((now) => new Map(now).set(key, { dx: from.dx + dx / view.scale, dy: from.dy + dy / view.scale }));
    };
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      // A card that was dragged must not also be chosen by the click that ends the drag
      if (travelled) {
        const swallow = (stop: Event): void => stop.stopPropagation();
        card.addEventListener('click', swallow, { capture: true, once: true });
        window.setTimeout(() => card.removeEventListener('click', swallow, { capture: true }), 0);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const shown: Box = {
    left: -view.x / view.scale,
    top: -view.y / view.scale,
    width: sized.width / view.scale,
    height: sized.height / view.scale,
  };
  const flowing = !reducedMotion();
  const percent = Math.round(view.scale * 100);

  return (
    <div
      role="group"
      aria-label={props.label}
      className="absolute inset-0 flex flex-col overflow-hidden"
      style={{ paddingRight: props.panelOpen ? MAP_PANEL : 0 }}
    >
      <div ref={room} className="relative min-h-0 flex-1">
        <CanvasViewport
          label={t('pathsCanvas')}
          view={view}
          onViewChange={setView}
          size={sized}
          onBackgroundClick={props.onBackgroundClick}
          className="absolute inset-0"
          onKey={(event) => {
            if (event.key === '0' || event.key === 'Home') {
              event.preventDefault();
              setView(fitView(content, sized));
            }
          }}
        >
          <svg aria-hidden="true" className="pointer-events-none absolute top-0 left-0 size-px overflow-visible">
            <defs>
              <marker id={`${arrowId}-on`} markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto">
                <path d="M0,0.5 L8,4.5 L0,8.5 z" className="fill-info-text" />
              </marker>
              <marker id={`${arrowId}-off`} markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto">
                <path d="M0,0.5 L8,4.5 L0,8.5 z" className="fill-foreground-tertiary" />
              </marker>
            </defs>
            {layout.edges.map((edge) => {
              const from = boxOf(edge.from);
              const to = boxOf(edge.to);
              if (from === undefined || to === undefined) return null;
              const dim = nearby !== null && !nearby.edges.has(edge.key);
              const strong = edge.chosen || (nearby?.edges.has(edge.key) ?? false);
              return (
                <path
                  key={edge.key}
                  d={edgeCurve(from, to, direction).d}
                  fill="none"
                  markerEnd={`url(#${arrowId}-${edge.chosen ? 'on' : 'off'})`}
                  className={
                    edge.chosen ? 'stroke-info-text' : strong ? 'stroke-foreground-secondary' : 'stroke-border-strong'
                  }
                  strokeWidth={edge.chosen ? 2.25 : strong ? 1.75 : 1.25}
                  strokeOpacity={dim ? 0.2 : edge.chosen ? 1 : 0.7}
                  strokeDasharray={edge.chosen && flowing ? '7 5' : undefined}
                >
                  {edge.chosen && flowing ? (
                    <animate attributeName="stroke-dashoffset" from="12" to="0" dur="0.9s" repeatCount="indefinite" />
                  ) : null}
                </path>
              );
            })}
          </svg>
          {layout.labels.map((row) => (
            <p
              key={row.step}
              aria-hidden="true"
              className="absolute w-20 text-right type-meta text-foreground-secondary"
              style={{ left: row.left, top: row.top, textAlign: direction === 'down' ? 'right' : 'left' }}
            >
              {row.step === 0 ? t('pathsStart') : t('pathsStep', { count: row.step })}
            </p>
          ))}
          {rows.map((row) => {
            const name = row.step === 0 ? t('pathsStart') : t('pathsStep', { count: row.step });
            return (
              <ol key={row.step} aria-label={name} className="contents">
                {row.ids.map((id) => {
                  const node = graph.byId.get(id);
                  const key = pathKey(row.step, id);
                  const box = boxOf(key);
                  if (node === undefined || box === undefined) return null;
                  const picked = id === row.picked;
                  const faded = nearby !== null && !nearby.keys.has(key);
                  return (
                    <li
                      key={key}
                      data-node=""
                      className="absolute touch-none"
                      style={{ left: box.left, top: box.top, width: NODE_WIDTH, height: NODE_HEIGHT }}
                      onPointerDown={(event) => grab(event, key)}
                      onPointerEnter={() => setLit(key)}
                      onPointerLeave={() => setLit((now) => (now === key ? null : now))}
                    >
                      <button
                        type="button"
                        ref={(element) => {
                          if (element === null) places.current.delete(key);
                          else places.current.set(key, element);
                        }}
                        aria-current={picked ? 'step' : undefined}
                        // The visible name comes first, so a voice command that says it finds the button
                        aria-label={t('pathsNodeName', { name: nameOf(node), path: node.path, count: node.linksIn })}
                        onClick={() => click(row.step, id)}
                        onKeyDown={(event) => walk(event, row.step, id)}
                        onFocus={() => setLit(key)}
                        onBlur={() => setLit((now) => (now === key ? null : now))}
                        className={cn(
                          'flex size-full cursor-grab items-center gap-2 rounded-md border px-3 text-left outline-offset-2 transition-opacity focus-visible:outline-2 active:cursor-grabbing',
                          picked
                            ? 'border-info-border bg-info-subtle text-info-text shadow-popover'
                            : 'border-border bg-surface text-foreground hover:bg-surface-subtle',
                          faded && 'opacity-40',
                        )}
                      >
                        <MapSwatch colour={props.colourOf(node)} />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate type-meta">{nameOf(node)}</span>
                          <span className="truncate type-meta text-foreground-secondary">{node.path}</span>
                        </span>
                        <span aria-hidden="true" className="num type-meta text-foreground-secondary">
                          {node.linksIn}
                        </span>
                      </button>
                    </li>
                  );
                })}
                {row.more > 0 ? (
                  <li
                    className="absolute flex items-center justify-center rounded-md border border-dashed border-border type-meta text-foreground-secondary"
                    style={moreStyle(boxOf(pathKey(row.step, MORE_ID)))}
                  >
                    {t('pathsMore', { count: row.more })}
                  </li>
                ) : null}
              </ol>
            );
          })}
        </CanvasViewport>

        <nav
          aria-label={t('pathsTrail')}
          data-canvas-control=""
          className="absolute inset-x-3 top-3 flex flex-col items-start gap-1.5"
        >
          <ol className="flex flex-wrap items-center gap-0.5 rounded-md border border-border bg-surface p-1 shadow-popover">
            {route.chain.map((id, step) => {
              const node = graph.byId.get(id);
              if (node === undefined) return null;
              const atEnd = step === route.chain.length - 1;
              return (
                <Fragment key={`${String(step)}:${id}`}>
                  {step > 0 ? (
                    <li aria-hidden="true" className="text-foreground-tertiary">
                      <ChevronRight className="size-3.5" />
                    </li>
                  ) : null}
                  <li>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-current={atEnd ? 'step' : undefined}
                      className={cn('max-w-40 truncate', atEnd && 'text-info-text')}
                      onClick={() => click(step, id)}
                    >
                      {nameOf(node)}
                    </Button>
                  </li>
                </Fragment>
              );
            })}
          </ol>
          <p className="w-fit rounded-md border border-border bg-surface px-2 py-1 type-meta text-foreground-secondary shadow-popover">
            {t('pathsStats', { clicks: route.chain.length - 1, out: chosenNode?.linksOut ?? 0 })}
          </p>
          {route.unreachable ? <Note>{t('pathsUnreachable')}</Note> : null}
          {last !== undefined && last.ids.length === 0 ? <Note>{t('pathsDeadEnd')}</Note> : null}
          {route.chain.length === 1 && !route.unreachable ? <Note>{t('pathsHint')}</Note> : null}
        </nav>

        <div
          role="group"
          aria-label={controls('label')}
          data-canvas-control=""
          className="absolute bottom-3 left-3 flex items-center gap-1 rounded-md border border-border bg-surface p-1 shadow-popover"
        >
          <IconButton
            icon={ZoomOut}
            label={controls('zoomOut')}
            disabled={view.scale <= MIN_SCALE}
            focusableWhenDisabled
            onClick={() => setView(stepZoom(view, -1, sized))}
          />
          <Button
            variant="ghost"
            size="sm"
            className="min-w-12 num"
            aria-label={controls('actualSize', { percent })}
            onClick={() => setView(zoomAt(view, 1, { x: sized.width / 2, y: sized.height / 2 }))}
          >
            {controls('percent', { percent })}
          </Button>
          <IconButton
            icon={ZoomIn}
            label={controls('zoomIn')}
            disabled={view.scale >= MAX_SCALE}
            focusableWhenDisabled
            onClick={() => setView(stepZoom(view, 1, sized))}
          />
          <IconButton icon={Maximize2} label={controls('fit')} onClick={() => setView(fitView(content, sized))} />
          <IconButton icon={Target} label={t('pathsCentre')} onClick={centreOnChosen} />
          <IconButton
            icon={direction === 'down' ? Columns3 : Rows3}
            label={direction === 'down' ? t('pathsAcross') : t('pathsDown')}
            onClick={() => {
              setDirection((now) => (now === 'down' ? 'across' : 'down'));
              setMoved(new Map());
            }}
          />
          <IconButton
            icon={Undo2}
            label={controls('reset')}
            disabled={moved.size === 0}
            focusableWhenDisabled
            onClick={() => setMoved(new Map())}
          />
          <IconButton
            icon={copied ? Check : Copy}
            label={copied ? t('pathsCopied') : t('pathsCopy')}
            onClick={copyPath}
          />
          <IconButton icon={Download} label={t('saveImage')} onClick={saveImage} />
          <IconButton
            icon={MapIcon}
            label={map ? controls('hideMap') : controls('showMap')}
            className="hidden sm:inline-flex"
            aria-pressed={map}
            onClick={() => setMap((on) => !on)}
          />
          <IconButton
            icon={CircleHelp}
            label={controls('help')}
            aria-expanded={help}
            aria-controls={help ? helpId : undefined}
            onClick={() => setHelp((on) => !on)}
          />
        </div>

        {help ? (
          <div
            id={helpId}
            role="region"
            aria-label={t('pathsHelpTitle')}
            data-canvas-control=""
            className="absolute bottom-12 left-3 w-md max-w-full rounded-lg border border-border bg-surface-elevated p-3 shadow-popover"
          >
            <p className="mb-2 type-body-strong text-foreground">{t('pathsHelpTitle')}</p>
            <ul className="flex flex-col gap-1 type-meta text-foreground-secondary">
              <li>{t('pathsHelpPan')}</li>
              <li>{t('pathsHelpZoom')}</li>
              <li>{t('pathsHelpMove')}</li>
              <li>{t('pathsHelpClick')}</li>
              <li>{t('pathsHelpKeys')}</li>
              <li>{t('pathsHelpFit')}</li>
            </ul>
          </div>
        ) : null}

        {map ? (
          <div className="absolute right-3 bottom-3">
            <Minimap
              label={t('pathsMap')}
              content={content}
              cards={cards}
              shown={shown}
              onMove={(centre) =>
                setView((now) => centerOn(now, { left: centre.x, top: centre.y, width: 0, height: 0 }, sized))
              }
            />
          </div>
        ) : null}
      </div>
      <ul
        aria-label={t('legend')}
        className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border-subtle px-4 py-2"
      >
        {props.legend.map((group) => (
          <li key={group.key} className="flex items-center gap-1.5 type-meta text-foreground-secondary">
            <MapSwatch colour={group.colour} />
            {group.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function moreStyle(box: Box | undefined): CSSProperties {
  return box === undefined
    ? { display: 'none' }
    : { left: box.left, top: box.top, width: box.width, height: box.height };
}

function Note({ children }: { children: string }): ReactElement {
  return (
    <p className="max-w-80 rounded-md border border-border bg-surface px-2 py-1 type-meta text-foreground-secondary shadow-popover">
      {children}
    </p>
  );
}
