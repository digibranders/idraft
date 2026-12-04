import { placeCompetitorColors } from '@/lib/entities/colors';
import type { BrandLeader, BrandLeadersResponse, ProjectEntity } from '@/lib/api/types';

/** Who a row is: you, a brand you track (it has a colour), or a name the answers present that you do not track. */
export type LeaderKind = 'own' | 'tracked' | 'other';

export interface LeaderRow {
  id: string;
  label: string;
  kind: LeaderKind;
  /** The tracked entity of a `tracked` or `own` row. */
  entityId: string | null;
  /** The answers that name the brand, or that recommend it. */
  count: number;
  /** 0 to 1 of `LeaderBoard.total`. */
  share: number;
  /** 1 is the most, over the whole list and not only the rows shown. */
  rank: number;
}

export interface LeaderBoard {
  /** The brands listed, most first. */
  rows: LeaderRow[];
  /** The own brand with its rank, also when it is not among `rows`. `null` when the project has none. */
  own: LeaderRow | null;
  /** What the shares are of: the counts of every brand. */
  total: number;
  /** How many brands have a count. */
  ranked: number;
}

const KINDS = { own: 'own', competitor: 'tracked', watch: 'tracked', other: 'other' } as const;

function rowOf(leader: BrandLeader): LeaderRow {
  return {
    id: leader.key,
    label: leader.name,
    kind: KINDS[leader.kind],
    entityId: leader.entity_id,
    count: leader.count,
    share: leader.share,
    rank: leader.rank,
  };
}

/** The ranked brands of one read. */
export function boardOf(response: BrandLeadersResponse): LeaderBoard {
  return {
    rows: response.data.map(rowOf),
    own: response.meta.own === null ? null : rowOf(response.meta.own),
    total: response.meta.total,
    ranked: response.meta.ranked,
  };
}

/**
 * The rows a card draws: the brands listed, and the own brand under them with its rank when it is outside them (and
 * has a count: a brand named in no answer has no row to draw).
 */
export function drawnRows(board: LeaderBoard): LeaderRow[] {
  const own = board.own;
  const listed = board.rows.some((row) => row.kind === 'own');
  return own === null || listed || own.count === 0 ? board.rows : [...board.rows, own];
}

/**
 * The palette slot of each tracked brand: you are slot 1; a competitor keeps the colour the project gave it, one
 * without takes the next free slot in name order, a seventh has none. The same placement every competitor card makes
 * from the tracked set, so a brand has one colour on the page.
 */
export function trackedSlots(entities: readonly ProjectEntity[] | null): ReadonlyMap<string, number> {
  const slots = new Map<string, number>();
  const competitors: { id: string; stored: number | null; name: string }[] = [];
  for (const row of entities ?? []) {
    if (row.removed_at !== null || row.role === 'watch') continue;
    if (row.role === 'own') slots.set(row.entity.entity_id, 1);
    else competitors.push({ id: row.entity.entity_id, stored: row.color_index, name: row.entity.canonical_name });
  }
  for (const [id, slot] of placeCompetitorColors(competitors, (a, b) => a.name.localeCompare(b.name)))
    slots.set(id, slot);
  return slots;
}
