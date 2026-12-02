'use client';

import { SlidersHorizontal } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState, type ReactElement, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Popover } from '@/components/ui/popover';
import { Select, type SelectOption } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  isPattern,
  type GraphCanvasTone,
  type GraphNames,
  type GraphOrient,
  type GraphSettings,
  type GraphSize,
  type MapViewId,
} from '@/lib/internal-links/graph-view';
import type { MapColourMode } from '@/lib/internal-links/map-graph';

export interface MapSettingsProps {
  view: MapViewId;
  includeAuto: boolean;
  onIncludeAuto: (on: boolean) => void;
  colour: MapColourMode;
  onColour: (mode: MapColourMode) => void;
  /** The Hubs view: what it draws beside the pages. */
  spokes: boolean;
  onSpokes: (on: boolean) => void;
  allLinks: boolean;
  onAllLinks: (on: boolean) => void;
  night: boolean;
  onNight: (on: boolean) => void;
  changes: boolean;
  onChanges: (on: boolean) => void;
  /** The tree views. */
  graph: GraphSettings;
  /** The levels the tree in view has. */
  deepest: number;
  onGraph: (patch: Partial<GraphSettings>) => void;
  onReset: () => void;
}

const CONTROL = 'w-44 shrink-0';
/** A pattern as a reader would write one: the addresses of a section, or the pages of a list. */
const PATTERN_EXAMPLE = String.raw`/blog/|\?page=`;

/** One setting: its name on the left, its control on the right. */
function Row({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div className="flex min-h-8 items-center justify-between gap-3 type-meta text-foreground-secondary">
      <span className="min-w-0">{label}</span>
      {children}
    </div>
  );
}

interface ChoiceProps<T extends string> {
  label: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
}

function Choice<T extends string>({ label, value, options, onChange }: ChoiceProps<T>): ReactElement {
  return (
    <Row label={label}>
      <Select
        aria-label={label}
        listLabel={label}
        size="sm"
        className={CONTROL}
        placeholder={label}
        value={value}
        options={options}
        onValueChange={onChange}
      />
    </Row>
  );
}

function Toggle({
  label,
  on,
  onChange,
}: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
}): ReactElement {
  return (
    <Row label={label}>
      <Switch aria-label={label} checked={on} onCheckedChange={(next) => onChange(next)} />
    </Row>
  );
}

interface RangeProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  text: (value: number) => string;
  onChange: (value: number) => void;
  /**
   * False for a setting the whole picture is worked out again for (the length of a line, the levels in view): the
   * handle moves freely and the picture follows when it is let go.
   */
  live?: boolean;
}

function Range({ label, value, min, max, step, text, onChange, live = true }: RangeProps): ReactElement {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  const commit = (): void => {
    if (draft !== null && draft !== value) onChange(draft);
    setDraft(null);
  };
  return (
    <Row label={label}>
      <span className={`flex items-center gap-2 ${CONTROL}`}>
        <input
          type="range"
          aria-label={label}
          aria-valuetext={text(shown)}
          min={min}
          max={max}
          step={step}
          value={shown}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (live) onChange(next);
            else setDraft(next);
          }}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
          className="h-7 min-w-0 flex-1 accent-primary focus-visible:focus-ring"
        />
        <span className="w-9 text-right num text-foreground">{text(shown)}</span>
      </span>
    </Row>
  );
}

const percent = (value: number): string => `${String(Math.round(value * 100))}%`;

/**
 * Everything that changes how the map is drawn, in one popover, so the toolbar keeps to what a reader reaches for
 * all the time: the search, the view and the highlight. Its rows follow the view: a tree view has its sizes, lines
 * and names; the Hubs view has its group lines, page links and changes.
 */
export function MapSettings(props: MapSettingsProps): ReactElement {
  const t = useTranslations('internalLinks.map');
  const { view, graph, onGraph } = props;
  const matchId = useId();
  const tree = view !== 'hubs' && view !== 'paths';
  const colourValue = tree && graph.byLevel ? 'level' : props.colour;
  const colours: SelectOption<'tier' | 'section' | 'level'>[] = [
    { value: 'tier', label: t('colourTier') },
    { value: 'section', label: t('colourSection') },
    ...(tree ? [{ value: 'level' as const, label: t('byLevel') }] : []),
  ];
  const sizes: SelectOption<GraphSize>[] = [
    { value: 'depth', label: t('byLevel') },
    { value: 'in', label: t('sizeIn') },
    { value: 'out', label: t('sizeOut') },
  ];
  const names: SelectOption<GraphNames>[] = [
    { value: 'auto', label: t('namesAuto') },
    { value: 'all', label: t('namesAll') },
    { value: 'none', label: t('namesNone') },
  ];
  const orients: SelectOption<GraphOrient>[] = [
    { value: 'lr', label: t('orientLr') },
    { value: 'tb', label: t('orientTb') },
    { value: 'rl', label: t('orientRl') },
    { value: 'bt', label: t('orientBt') },
  ];
  const tones: SelectOption<GraphCanvasTone>[] = [
    { value: 'auto', label: t('canvasAuto') },
    { value: 'theme', label: t('canvasTheme') },
    { value: 'night', label: t('canvasNight') },
  ];
  const level = graph.level === 0 ? props.deepest : Math.min(graph.level, props.deepest);
  const matchOk = isPattern(graph.match);
  return (
    <Popover
      align="end"
      width="narrow"
      aria-label={t('settings')}
      // Every setting of a tree view fits a laptop screen without scrolling
      className="max-h-(--available-height) w-80"
      trigger={
        <Button variant="secondary" size="sm">
          <Icon icon={SlidersHorizontal} size="sm" className="text-foreground-tertiary" />
          {t('settings')}
        </Button>
      }
    >
      <div className="flex items-center justify-between">
        {/* The popover is named Settings (its label); a heading here would sit outside the page's outline */}
        <p aria-hidden="true" className="type-subsection-title text-foreground">
          {t('settings')}
        </p>
        {tree ? (
          <Button variant="ghost" size="sm" onClick={props.onReset}>
            {t('settingsReset')}
          </Button>
        ) : null}
      </div>
      <div className="flex flex-col gap-0.5">
        <Choice
          label={t('links')}
          value={props.includeAuto ? 'auto' : 'editorial'}
          options={[
            { value: 'editorial', label: t('linksEditorial') },
            { value: 'auto', label: t('linksAuto') },
          ]}
          onChange={(value) => props.onIncludeAuto(value === 'auto')}
        />
        <Choice
          label={t('colourBy')}
          value={colourValue}
          options={colours}
          onChange={(value) => {
            if (tree) onGraph({ byLevel: value === 'level' });
            if (value !== 'level') props.onColour(value);
          }}
        />
        {tree ? (
          <>
            <Choice label={t('sizeBy')} value={graph.size} options={sizes} onChange={(size) => onGraph({ size })} />
            <Choice
              label={t('names')}
              value={graph.names}
              options={names}
              onChange={(value) => onGraph({ names: value })}
            />
            <Range
              label={t('levels')}
              value={level}
              min={1}
              max={Math.max(1, props.deepest)}
              step={1}
              text={(value) => (value >= props.deepest ? t('levelsAll') : String(value))}
              onChange={(value) => onGraph({ level: value >= props.deepest ? 0 : value })}
              live={false}
            />
            <Range
              label={t('pageSize')}
              value={graph.dot}
              min={0.5}
              max={2.5}
              step={0.1}
              text={percent}
              onChange={(dot) => onGraph({ dot })}
            />
            {view === 'tree' ? (
              <Choice
                label={t('direction')}
                value={graph.orient}
                options={orients}
                onChange={(orient) => onGraph({ orient })}
              />
            ) : (
              <Range
                label={t('lineLength')}
                value={graph.length}
                min={0.5}
                max={3}
                step={0.1}
                text={percent}
                onChange={(length) => onGraph({ length })}
                live={false}
              />
            )}
            <Range
              label={t('lineOpacity')}
              value={graph.opacity}
              min={0.1}
              max={1}
              step={0.05}
              text={percent}
              onChange={(opacity) => onGraph({ opacity })}
            />
            <Range
              label={t('lineWidth')}
              value={graph.width}
              min={0.5}
              max={4}
              step={0.25}
              text={String}
              onChange={(width) => onGraph({ width })}
            />
            <Choice
              label={t('canvasTone')}
              value={graph.canvas}
              options={tones}
              onChange={(canvas) => onGraph({ canvas })}
            />
            {view === 'diagram' ? (
              <Toggle label={t('keepDropped')} on={graph.fix} onChange={(fix) => onGraph({ fix })} />
            ) : null}
            <div className="flex flex-col gap-1 pt-1 type-meta text-foreground-secondary">
              <label htmlFor={matchId}>{t('match')}</label>
              <Input
                id={matchId}
                size="sm"
                value={graph.match}
                placeholder={PATTERN_EXAMPLE}
                aria-invalid={!matchOk}
                onChange={(event) => onGraph({ match: event.target.value })}
              />
              {matchOk ? null : <p className="text-negative-text">{t('matchBroken')}</p>}
            </div>
          </>
        ) : view === 'paths' ? null : (
          <>
            <Toggle label={t('groupLines')} on={props.spokes} onChange={props.onSpokes} />
            <Toggle label={t('allLinks')} on={props.allLinks} onChange={props.onAllLinks} />
            <Toggle label={t('nightCanvas')} on={props.night} onChange={props.onNight} />
            <Toggle label={t('changesLabel')} on={props.changes} onChange={props.onChanges} />
            <p className="type-meta text-foreground-tertiary">{t('changesHint')}</p>
          </>
        )}
      </div>
    </Popover>
  );
}
