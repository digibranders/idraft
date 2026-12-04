import { describe, expect, it } from 'vitest';

import { boardOf, drawnRows, trackedSlots } from './leader-rows';
import type { BrandLeader, BrandLeadersResponse, ProjectEntity } from '@/lib/api/types';

const leader = (over: Partial<BrandLeader> & Pick<BrandLeader, 'key' | 'name' | 'kind' | 'rank'>): BrandLeader => ({
  entity_id: over.kind === 'other' ? null : `entity-${over.key}`,
  count: 5,
  share: 0.1,
  ...over,
});

const response = (data: BrandLeader[], own: BrandLeader | null, ranked = data.length): BrandLeadersResponse => ({
  data,
  meta: { measure: 'mentions', total: 50, ranked, own, coverage: { answers: 10, read: 10 } },
});

describe('the rows of a top card', () => {
  it('names tracked competitors and watched brands tracked, and every other name other', () => {
    const board = boardOf(
      response(
        [
          leader({ key: 'a', name: 'Acme', kind: 'competitor', rank: 1 }),
          leader({ key: 'b', name: 'Gartner', kind: 'watch', rank: 2 }),
          leader({ key: 'c', name: 'Wipro', kind: 'other', rank: 3 }),
        ],
        null,
      ),
    );
    expect(board.rows.map((row) => row.kind)).toEqual(['tracked', 'tracked', 'other']);
    expect(board.rows[2]?.entityId).toBeNull();
  });

  it('adds the own brand under the list with its rank when it is outside the list', () => {
    const own = leader({ key: 'own', name: 'Fynix', kind: 'own', rank: 14, count: 2 });
    const board = boardOf(response([leader({ key: 'a', name: 'Acme', kind: 'competitor', rank: 1 })], own, 20));
    expect(drawnRows(board).map((row) => [row.label, row.rank])).toEqual([
      ['Acme', 1],
      ['Fynix', 14],
    ]);
  });

  it('does not repeat the own brand when it is in the list', () => {
    const own = leader({ key: 'own', name: 'Fynix', kind: 'own', rank: 1 });
    const board = boardOf(response([own], own));
    expect(drawnRows(board)).toHaveLength(1);
  });

  it('draws no row for an own brand that no answer names', () => {
    const own = leader({ key: 'own', name: 'Fynix', kind: 'own', rank: 3, count: 0, share: 0 });
    const board = boardOf(response([leader({ key: 'a', name: 'Acme', kind: 'competitor', rank: 1 })], own, 2));
    expect(drawnRows(board).map((row) => row.label)).toEqual(['Acme']);
  });
});

const entity = (
  id: string,
  role: ProjectEntity['role'],
  name: string,
  colorIndex: number | null,
  removedAt: string | null = null,
): ProjectEntity =>
  ({
    entity: { entity_id: id, canonical_name: name },
    role,
    color_index: colorIndex,
    removed_at: removedAt,
  }) as unknown as ProjectEntity;

describe('the colour of a tracked brand', () => {
  it('gives you slot 1, keeps a stored colour and leaves out watched and removed brands', () => {
    const slots = trackedSlots([
      entity('own', 'own', 'Fynix', null),
      entity('b', 'competitor', 'Beta', 4),
      entity('a', 'competitor', 'Alpha', null),
      entity('w', 'watch', 'Gartner', null),
      entity('r', 'competitor', 'Gone', 2, '2026-11-01T00:00:00Z'),
    ]);
    expect(slots.get('own')).toBe(1);
    expect(slots.get('b')).toBe(4);
    expect(slots.get('a')).toBe(2);
    expect(slots.has('w')).toBe(false);
    expect(slots.has('r')).toBe(false);
  });

  it('is empty before the tracked set has loaded', () => {
    expect(trackedSlots(null).size).toBe(0);
  });
});
