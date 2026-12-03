'use client';

import { Route, Workflow, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';

import { MapSwatch } from './map-swatch';
import { pageHref, VisitLink } from '@/components/app/link-canvas/visit-link';
import { MAP_PANEL } from '@/components/app/link-map/map-room';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { formatInteger } from '@/lib/format';
import type { MapColour, MapNode } from '@/lib/internal-links/map-graph';

/** A list longer than this has a box to filter it. */
const FILTER_OVER = 12;
/** Height of a row of a list, in pixels: a list never shrinks below its first rows. */
const ROW_HEIGHT = 28;
const MIN_ROWS = 3;

export interface MapCardFacts {
  /** Clicks from the home page, null when the home page does not reach it. */
  depth: number | null;
  /** The best rank among the keywords tracked for the page, null when none is ranked. */
  rank: number | null;
  /** Citations in AI answers, null when no answer was collected. */
  citations: number | null;
}

/** The docked frame: it stands on the right of the canvas, so it never covers the map. */
export function PanelFrame({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <aside
      aria-label={label}
      // On a short screen the two lists cannot both keep their rows: the panel scrolls, so the second is not cut off
      className="absolute inset-y-0 right-0 z-(--z-pinned-cell) flex min-h-0 max-w-full flex-col gap-3 overflow-x-hidden overflow-y-auto border-l border-border bg-surface-elevated p-3"
      style={{ width: MAP_PANEL }}
    >
      {children}
    </aside>
  );
}

/** What a link drawn in the map looks like, so the lists tell the two directions apart without colour. */
function LineSample({ direction }: { direction: 'in' | 'out' }): ReactElement {
  return (
    <span
      aria-hidden="true"
      className="w-5 shrink-0"
      style={{
        borderTopWidth: '3px',
        borderTopStyle: direction === 'in' ? 'dotted' : 'solid',
        borderTopColor: direction === 'in' ? 'var(--chart-positive)' : 'var(--chart-1)',
      }}
    />
  );
}

export type ListSide = 'in' | 'out' | 'lens';

export interface PageRow {
  id: string;
  path: string;
  colour: MapColour;
}

interface PageListProps {
  side: ListSide;
  /** The name of the list: "Linked from". The count follows it. */
  name: string;
  rows: readonly PageRow[];
  /** Every page of the list, counting those of groups switched off, which have no row. */
  total: number;
  onPick: (id: string) => void;
  /** A press on the chip under a column: this list scrolls into view and takes the keys. */
  focusAsked: number;
}

/**
 * A list of pages, most linked first. A page in it is a button: choosing it puts that page in the middle of the map.
 * The lists share the height the panel has left and scroll inside it; a long one has a box to filter it.
 */
function PageList({ side, name, rows, total, onPick, focusAsked }: PageListProps): ReactElement {
  const t = useTranslations('internalLinks.map');
  const [text, setText] = useState('');
  const section = useRef<HTMLElement>(null);
  const filterBox = useRef<HTMLInputElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  // A request that was already made when the list appeared (an earlier chip press) is not this list's
  const seen = useRef(focusAsked);
  const shown = useMemo(() => {
    const needle = text.trim().toLowerCase();
    return needle === '' ? rows : rows.filter((row) => row.path.toLowerCase().includes(needle));
  }, [rows, text]);
  const filtered = text.trim() !== '';
  const hasFilter = rows.length > FILTER_OVER;
  useEffect(() => {
    if (focusAsked === seen.current) return;
    seen.current = focusAsked;
    const box = section.current;
    // jsdom has no scrollIntoView
    if (box !== null && typeof box.scrollIntoView === 'function') box.scrollIntoView({ block: 'nearest' });
    (filterBox.current ?? first.current)?.focus();
  }, [focusAsked]);
  const rowsShown = Math.min(rows.length, MIN_ROWS);
  return (
    <section
      ref={section}
      data-list={side}
      className="flex min-h-0 flex-col gap-1"
      // A section never shrinks below its heading, its filter and the first rows of its list
      style={{
        flex: '0 1 auto',
        minHeight: rows.length === 0 ? undefined : 22 + (hasFilter ? 32 : 0) + rowsShown * ROW_HEIGHT + 2,
      }}
    >
      <p className="flex items-center gap-2 type-label text-foreground-secondary">
        {side === 'lens' ? null : <LineSample direction={side} />}
        <span className="num">
          {filtered ? t('listFiltered', { name, shown: shown.length, total }) : t('listCount', { name, count: total })}
        </span>
      </p>
      {rows.length === 0 ? (
        <p className="type-meta text-foreground-tertiary">{t('listNone')}</p>
      ) : (
        <>
          {hasFilter ? (
            <Input
              ref={filterBox}
              size="sm"
              type="search"
              value={text}
              onValueChange={setText}
              placeholder={t('listFilter', { count: total })}
              aria-label={t('listFilterLabel', { name })}
              maxLength={200}
            />
          ) : null}
          <ul
            aria-label={t('listCount', { name, count: total })}
            className="flex min-h-0 flex-col overflow-y-auto rounded-md border border-border-subtle"
            style={{ flex: '1 1 auto', minHeight: rowsShown * ROW_HEIGHT + 2 }}
          >
            {shown.map((row, index) => (
              <li key={row.id} className="shrink-0">
                <button
                  ref={index === 0 ? first : undefined}
                  type="button"
                  title={row.path}
                  aria-label={t('pickPage', { path: row.path })}
                  onClick={() => onPick(row.id)}
                  className="flex h-7 w-full items-center gap-2 px-2 text-left type-meta text-foreground hover:bg-surface-hover focus-visible:focus-ring-inset"
                >
                  <MapSwatch colour={row.colour} />
                  <span className="min-w-0 flex-1 truncate">{row.path}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <li className="flex items-baseline gap-1.5 type-meta text-foreground-secondary">
      <span className="num type-body-strong text-foreground">{value}</span>
      {label}
    </li>
  );
}

export interface MapPagePanelProps {
  node: MapNode;
  /** The crawled site's host, for the link to the live page; no link when it is empty. */
  host: string;
  /** The tier of the page, or Untiered. */
  tier: string;
  colour: MapColour;
  /** What the page read gives, a figure only where it has one. */
  facts?: MapCardFacts | undefined;
  /** Pages that link to it and pages it links to that are on the map, with their colours. */
  from: readonly PageRow[];
  to: readonly PageRow[];
  /** How many pages link to it and how many it links to, with the pages of groups switched off. */
  fromTotal: number;
  toTotal: number;
  /** The list a chip under a column of the map asked for, with a counter that changes on each press. */
  focusList: { side: 'left' | 'right'; asked: number } | null;
  onClose: () => void;
  onDetails: () => void;
  onJourney: () => void;
  onFindPath: () => void;
  onPick: (id: string) => void;
}

/** The panel of the selected page: what it is, the ways on from here, and who links to it and whom it links to. */
export function MapPagePanel(props: MapPagePanelProps): ReactElement {
  const { node, facts } = props;
  const t = useTranslations('internalLinks.map');
  const visit = pageHref(props.host, node.path);
  return (
    <PanelFrame label={t('panel')}>
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="type-body-strong wrap-anywhere text-foreground">{node.path}</p>
          <p className="type-meta wrap-anywhere text-foreground-secondary">
            {node.title === '' ? t('cardNoTitle') : node.title}
          </p>
        </div>
        <IconButton icon={X} label={t('cardClose')} size="icon-xs" onClick={props.onClose} />
      </div>
      {/* The facts share lines, and the actions one row: the lists below are what the panel is for */}
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <li className="flex items-center gap-2 type-meta text-foreground">
          <MapSwatch colour={props.colour} />
          {props.tier}
        </li>
        {facts !== undefined && facts.depth !== null ? (
          <Fact label={t('cardDepth')} value={formatInteger(facts.depth)} />
        ) : null}
        {facts !== undefined && facts.rank !== null ? (
          <Fact label={t('cardRank')} value={formatInteger(facts.rank)} />
        ) : null}
        {facts !== undefined && facts.citations !== null ? (
          <Fact label={t('cardCitations')} value={formatInteger(facts.citations)} />
        ) : null}
        {node.sitewideFrom > 0 ? (
          <li className="basis-full type-meta text-foreground-secondary">
            {t('cardSitewide', { count: node.sitewideFrom })}
          </li>
        ) : null}
      </ul>
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="sm" onClick={props.onDetails}>
          {t('details')}
        </Button>
        {/* Icons with their names: three labelled buttons do not fit on one row of the panel */}
        <IconButton
          icon={Workflow}
          label={t('openJourney')}
          size="icon-sm"
          variant="secondary"
          onClick={props.onJourney}
        />
        <IconButton icon={Route} label={t('findPath')} size="icon-sm" variant="secondary" onClick={props.onFindPath} />
        {visit === null ? null : <VisitLink href={visit} label={t('visit', { path: node.path })} size="icon-sm" />}
      </div>
      {node.degree === 0 ? (
        <p className="rounded-md bg-surface-subtle p-2 type-meta text-foreground-secondary">{t('cardNoLinks')}</p>
      ) : (
        <>
          <PageList
            key={`in-${node.id}`}
            side="in"
            name={t('listFrom')}
            rows={props.from}
            total={props.fromTotal}
            onPick={props.onPick}
            focusAsked={props.focusList?.side === 'left' ? props.focusList.asked : 0}
          />
          <PageList
            key={`out-${node.id}`}
            side="out"
            name={t('listTo')}
            rows={props.to}
            total={props.toTotal}
            onPick={props.onPick}
            focusAsked={props.focusList?.side === 'right' ? props.focusList.asked : 0}
          />
        </>
      )}
    </PanelFrame>
  );
}

export interface MapLensPanelProps {
  /** The name of the highlight. */
  title: string;
  rows: readonly PageRow[];
  /** Every page the highlight finds, with the pages of groups switched off. */
  total: number;
  onClose: () => void;
  onPick: (id: string) => void;
}

/** With a problem chosen and no page selected, the panel lists the pages that have it. */
export function MapLensPanel({ title, rows, total, onClose, onPick }: MapLensPanelProps): ReactElement {
  const t = useTranslations('internalLinks.map');
  return (
    <PanelFrame label={t('panelLens')}>
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="type-body-strong text-foreground">{title}</p>
          <p className="type-meta text-foreground-secondary">{t('lensPanelText', { count: total })}</p>
        </div>
        <IconButton icon={X} label={t('lensPanelClose')} size="icon-xs" onClick={onClose} />
      </div>
      <PageList side="lens" name={t('listPages')} rows={rows} total={total} onPick={onPick} focusAsked={0} />
    </PanelFrame>
  );
}
