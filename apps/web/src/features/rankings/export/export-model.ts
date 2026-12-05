import type { RankCell, TrackedKeywordRow } from '@/lib/api/types';
import { safeText } from '@/lib/csv/csv-write';
import type { ColumnKind, ExportKpi, ExportSheet, ExportValue } from '@/lib/export/workbook-types';
import { gscCount } from '../gsc-counts';
import type { Device, PairedRow } from '../keyword-pairs';

/** The words of the file, from the catalog, so the model itself holds no text a person reads. */
export interface ExportLabels {
  keyword: string;
  rank: string;
  desktop: string;
  mobile: string;
  url: string;
  volume: string;
  clicks: string;
  impressions: string;
  difficulty: string;
  cpc: string;
  intent: string;
  priority: string;
  groups: string;
  checked: string;
  keywords: string;
  top3: string;
  top10: string;
  top20: string;
  /** The name of each intent as the table shows it; an intent without a name leaves its cell empty. */
  intents: Readonly<Record<string, string>>;
}

const TOPS = [3, 10, 20] as const;

/** A rank as a number up to the depth read; beyond it `>` and that depth; nothing for a keyword not checked yet. */
export function rankCell(cell: RankCell | undefined): ExportValue {
  if (cell === undefined) return null;
  if (cell.state === 'ranked' && cell.rank !== null) return cell.rank;
  if (cell.state === 'beyond_depth' && cell.depth_requested !== null) return `>${String(cell.depth_requested)}`;
  return null;
}

/** The tracked keyword of a row on the device shown, or none when it is not tracked there. */
function trackedIn(row: PairedRow, device: Device): TrackedKeywordRow[] {
  const found = row.devices[device];
  return found === null ? [] : [found];
}

/** A figure the API sends as a number or as a decimal string, as a number. */
function number(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function latestCheck(tracked: readonly TrackedKeywordRow[]): Date | null {
  const times = tracked.map((row) => row.state.current.observed_at).filter((at): at is string => at !== null);
  const latest = times.sort().at(-1);
  if (latest === undefined) return null;
  const checked = new Date(latest);
  return Number.isNaN(checked.getTime()) ? null : checked;
}

/** The table of the export and the counts above it; the screen names the sheet. */
export type KeywordExport = Required<Pick<ExportSheet, 'kpis' | 'columns' | 'rows'>>;

/**
 * The table as it is shown, one row for each keyword with its rank on the device shown, and the counts
 * of the strip above it: the keywords of the device shown, and those in the top 3, 10 and 20.
 */
export function buildExport(rows: readonly PairedRow[], device: Device, labels: ExportLabels): KeywordExport {
  const tracked = rows.flatMap((row) => trackedIn(row, device));
  const within = (limit: number): number =>
    tracked.filter((row) => row.state.current.state === 'ranked' && (row.state.current.rank ?? Infinity) <= limit)
      .length;
  const kpis: ExportKpi[] = [
    { label: labels.keywords, value: tracked.length },
    { label: labels.top3, value: within(TOPS[0]) },
    { label: labels.top10, value: within(TOPS[1]) },
    { label: labels.top20, value: within(TOPS[2]) },
  ];
  const columns: [ColumnKind, string][] = [
    ['title', labels.keyword],
    ['rank', `${labels.rank} (${labels[device]})`],
    ['url', labels.url],
    ['integer', labels.volume],
    ['integer', labels.clicks],
    ['integer', labels.impressions],
    ['score', labels.difficulty],
    ['currency', labels.cpc],
    ['text', labels.intent],
    ['score', labels.priority],
    ['list', labels.groups],
    ['datetime', labels.checked],
  ];
  const body = rows.map((row): ExportValue[] => {
    const current = row.devices[device]?.state.current;
    return [
      safeText(row.keyword.text),
      rankCell(current),
      current?.state === 'ranked' ? (current.url?.canonical_url ?? null) : null,
      number(row.metrics?.search_volume.value),
      gscCount(row, 'clicks'),
      gscCount(row, 'impressions'),
      row.metrics?.keyword_difficulty ?? null,
      number(row.metrics?.cpc_usd),
      labels.intents[row.intent] ?? null,
      row.priority,
      (row.groups ?? []).map((group) => group.path).join('; ') || null,
      latestCheck(trackedIn(row, device)),
    ];
  });
  return { kpis, columns: columns.map(([kind, header]) => ({ kind, header })), rows: body };
}

/** The group sheets of a workbook at most; the keywords of a group after them are on the first sheet only. */
export const GROUP_SHEETS_MAX = 25;

/** The name of the top level group a path starts with: a path joins names with `/`. */
const topGroup = (path: string): string => path.split('/')[0]?.trim() ?? '';

/**
 * One table for each top level group, in the order the groups first appear in the list, with the counts of that
 * group alone. A keyword in two groups is in both tables; a keyword in no group is in none.
 */
export function buildGroupExports(rows: readonly PairedRow[], device: Device, labels: ExportLabels): ExportSheet[] {
  const byGroup = new Map<string, PairedRow[]>();
  for (const row of rows) {
    for (const name of new Set((row.groups ?? []).map((group) => topGroup(group.path)))) {
      if (name === '') continue;
      const list = byGroup.get(name);
      if (list === undefined) byGroup.set(name, [row]);
      else list.push(row);
    }
  }
  return [...byGroup]
    .slice(0, GROUP_SHEETS_MAX)
    .map(([name, list]) => ({ name, ...buildExport(list, device, labels) }));
}
