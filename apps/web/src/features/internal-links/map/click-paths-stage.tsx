'use client';

import { useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
} from 'react';

import { MapSwatch } from './map-swatch';
import { MAP_PANEL } from '@/components/app/link-map/map-room';
import { EmptyState } from '@/components/app/status/empty-state';
import { linkIndex, type LinkIndex } from '@/lib/internal-links/graph-view';
import { pathRows, shortestChain, validChain, type PathRow } from '@/lib/internal-links/click-paths';
import type { MapColour, MapGraph, MapNode } from '@/lib/internal-links/map-graph';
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
  /** The panel is docked on the right, so the ladder stands left of it. */
  panelOpen: boolean;
  label: string;
  onSelect: (id: string | null) => void;
}

interface Line {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  chosen: boolean;
}

const nodeKey = (step: number, id: string): string => `${String(step)}:${id}`;

/**
 * The Click paths view: rows of pages, one click apart. The first row is the home page; the pages of the next row
 * are the ones the chosen page links to. A page chosen in the search box or a list gets the fewest clicks that lead
 * to it, a page clicked here extends the path it was clicked on.
 */
export function ClickPathsStage(props: ClickPathsStageProps): ReactElement {
  const t = useTranslations('internalLinks.map');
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

  const inner = useRef<HTMLDivElement>(null);
  const places = useRef(new Map<string, HTMLElement>());
  const [lines, setLines] = useState<Line[]>([]);
  const measure = useCallback((): void => {
    const box = inner.current?.getBoundingClientRect();
    if (box === undefined) return;
    const next: Line[] = [];
    rows.forEach((row, at) => {
      const below = rows[at + 1];
      const from = row.picked === null ? undefined : places.current.get(nodeKey(row.step, row.picked));
      if (below === undefined || from === undefined) return;
      const start = from.getBoundingClientRect();
      for (const id of below.ids) {
        const to = places.current.get(nodeKey(below.step, id))?.getBoundingClientRect();
        if (to === undefined) continue;
        next.push({
          key: `${nodeKey(row.step, row.picked ?? '')}>${id}`,
          x1: start.left + start.width / 2 - box.left,
          y1: start.bottom - box.top,
          x2: to.left + to.width / 2 - box.left,
          y2: to.top - box.top,
          chosen: id === below.picked,
        });
      }
    });
    setLines(next);
  }, [rows]);
  const empty = home === null || rows.length === 0;
  // Lines follow the rows, and a row that wraps differently when the room changes. The observer is attached while
  // the ladder is on screen, so a crawl that gets its home page later is watched too.
  useLayoutEffect(() => {
    measure();
    const node = inner.current;
    if (node === null || typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(measure);
    watch.observe(node);
    return () => watch.disconnect();
  }, [measure, empty]);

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

  if (home === null || rows.length === 0) {
    return <EmptyState title={t('pathsNoHomeTitle')} reason={t('pathsNoHome')} headingLevel={3} />;
  }

  const click = (step: number, id: string): void => {
    landed.current = false;
    setClicked([...route.chain.slice(0, step), id]);
    props.onSelect(id);
  };
  const last = rows.at(-1);

  return (
    <div
      role="group"
      aria-label={props.label}
      className="absolute inset-0 flex flex-col overflow-hidden"
      style={{ paddingRight: props.panelOpen ? MAP_PANEL : 0 }}
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div ref={inner} className="relative flex flex-col gap-10">
          <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-visible">
            {lines.map((line) => (
              <path
                key={line.key}
                d={`M${String(line.x1)},${String(line.y1)} C${String(line.x1)},${String((line.y1 + line.y2) / 2)} ${String(line.x2)},${String((line.y1 + line.y2) / 2)} ${String(line.x2)},${String(line.y2)}`}
                fill="none"
                className={line.chosen ? 'stroke-info-text' : 'stroke-border-strong'}
                strokeWidth={line.chosen ? 2 : 1}
                strokeOpacity={line.chosen ? 1 : 0.6}
              />
            ))}
          </svg>
          {rows.map((row) => (
            <Row key={row.step} row={row} graph={graph} colourOf={props.colourOf} places={places} onClick={click} />
          ))}
        </div>
        {route.unreachable ? <p className="mt-4 type-meta text-foreground-secondary">{t('pathsUnreachable')}</p> : null}
        {last !== undefined && last.ids.length === 0 ? (
          <p className="mt-4 type-meta text-foreground-secondary">{t('pathsDeadEnd')}</p>
        ) : null}
        {route.chain.length === 1 && !route.unreachable ? (
          <p className="mt-4 type-meta text-foreground-secondary">{t('pathsHint')}</p>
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

interface RowProps {
  row: PathRow;
  graph: MapGraph;
  colourOf: (node: MapNode) => MapColour;
  places: RefObject<Map<string, HTMLElement>>;
  onClick: (step: number, id: string) => void;
}

/** One click of the ladder: its name on the left and its pages in a line, wrapped when there are many. */
function Row({ row, graph, colourOf, places, onClick }: RowProps): ReactElement {
  const t = useTranslations('internalLinks.map');
  const name = row.step === 0 ? t('pathsStart') : t('pathsStep', { count: row.step });
  return (
    <div className="flex items-start gap-3">
      <p className="w-16 shrink-0 pt-1.5 type-meta text-foreground-secondary">{name}</p>
      <ol aria-label={name} className="flex min-w-0 flex-1 flex-wrap justify-center gap-2">
        {row.ids.map((id) => {
          const node = graph.byId.get(id);
          if (node === undefined) return null;
          const picked = id === row.picked;
          const label = node.name === '' ? t('home') : node.name;
          return (
            <li key={id}>
              <button
                type="button"
                ref={(element) => {
                  const key = nodeKey(row.step, id);
                  if (element === null) places.current.delete(key);
                  else places.current.set(key, element);
                }}
                aria-current={picked ? 'step' : undefined}
                // The visible name comes first, so a voice command that says it finds the button
                aria-label={t('pathsNodeName', { name: label, path: node.path, count: node.linksIn })}
                onClick={() => onClick(row.step, id)}
                className={cn(
                  'inline-flex max-w-44 items-center gap-1.5 rounded-md border px-2 py-1 type-meta outline-offset-2 focus-visible:outline-2',
                  picked
                    ? 'border-info-border bg-info-subtle text-info-text'
                    : 'border-border bg-surface text-foreground hover:bg-surface-subtle',
                )}
              >
                <MapSwatch colour={colourOf(node)} />
                <span className="truncate">{label}</span>
              </button>
            </li>
          );
        })}
        {row.more > 0 ? (
          <li className="rounded-md border border-dashed border-border px-2 py-1 type-meta text-foreground-secondary">
            {t('pathsMore', { count: row.more })}
          </li>
        ) : null}
      </ol>
    </div>
  );
}
