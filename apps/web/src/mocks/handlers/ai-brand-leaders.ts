import { HttpResponse, type HttpHandler } from 'msw';

import { projectCaller } from './access';
import { isActiveRole } from '../entities-state';
import { mock } from '../respond';
import type { BrandLeader, BrandLeadersResponse } from '@/lib/api/types';

/**
 * `GET ai/brands/leaders` (contract C9): the brands the answers name or recommend most. A fixture: the counts are
 * sample values (a fixture may have them, a production build never asks the mock), shaped as the API shapes them.
 * Tracked brands take the sample counts in the order the project lists them, and the names no tracked entity claims
 * come from a fixed list, so the card can be seen with you inside and outside the ten.
 */

const P = '/api/v1/workspaces/{workspace_id}/projects/{project_id}';
const MAX_LIMIT = 25;
const DEFAULT_LIMIT = 10;
const COVERAGE = { answers: 240, read: 240 } as const;

/** Names the answers present that the project does not track, with the sample mentions and recommendations of each. */
const OTHERS: readonly (readonly [string, number, number])[] = [
  ['HubSpot', 96, 41],
  ['Salesforce', 88, 36],
  ['Zoho', 64, 22],
  ['Pipedrive', 52, 19],
  ['Freshworks', 41, 14],
  ['Monday.com', 33, 9],
  ['Zendesk', 29, 8],
  ['Copper', 21, 6],
  ['Insightly', 17, 4],
  ['Keap', 12, 3],
];

/** Sample counts of the tracked brands, by their place in the project's list; you are the fifth of the mentions. */
const OWN_SAMPLE = [38, 11] as const;
const COMPETITOR_SAMPLES: readonly (readonly [number, number])[] = [
  [74, 30],
  [58, 21],
  [47, 16],
  [36, 12],
  [27, 7],
  [19, 5],
];

type Measure = 'mentions' | 'recommendations';

const isMeasure = (value: string | null): value is Measure => value === 'mentions' || value === 'recommendations';

export const aiBrandLeaderHandlers: HttpHandler[] = [
  mock('get', `${P}/ai/brands/leaders`, ({ request, cookies, params }) => {
    const caller = projectCaller(request, cookies, params.workspace_id, params.project_id, {
      permission: 'data:read',
      query: [...new Set(new URL(request.url).searchParams.keys())],
    });
    if (caller instanceof Response) return caller;
    const url = new URL(request.url);
    const asked = url.searchParams.get('measure');
    const measure: Measure = isMeasure(asked) ? asked : 'mentions';
    const limit = Math.min(Number(url.searchParams.get('limit') ?? DEFAULT_LIMIT) || DEFAULT_LIMIT, MAX_LIMIT);
    const column = measure === 'mentions' ? 0 : 1;

    const roles = caller.world.roles.filter(
      (role) =>
        role.project_id === caller.project.project_id &&
        isActiveRole(role) &&
        (role.role === 'own' || role.role === 'competitor') &&
        role.track_ai !== false,
    );
    const tracked: { key: string; name: string; kind: 'own' | 'competitor'; entityId: string; count: number }[] = [];
    let competitor = 0;
    for (const role of roles) {
      const entity = caller.world.entities.find((candidate) => candidate.entity_id === role.entity_id);
      if (entity === undefined || (role.role !== 'own' && role.role !== 'competitor')) continue;
      const sample = role.role === 'own' ? OWN_SAMPLE : (COMPETITOR_SAMPLES[competitor++] ?? [3, 1]);
      tracked.push({
        key: `entity:${entity.entity_id}`,
        name: entity.canonical_name,
        kind: role.role,
        entityId: entity.entity_id,
        count: sample[column],
      });
    }

    const counted = [
      ...tracked.map((entry) => ({ ...entry })),
      ...OTHERS.map(([name, mentions, recommended]) => ({
        key: `brand:${name.toLowerCase()}`,
        name,
        kind: 'other' as const,
        entityId: null,
        count: column === 0 ? mentions : recommended,
      })),
    ]
      .filter((entry) => entry.count > 0)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    const total = counted.reduce((sum, entry) => sum + entry.count, 0);
    const ranked: BrandLeader[] = counted.map((entry, index) => ({
      key: entry.key,
      name: entry.name,
      kind: entry.kind,
      entity_id: entry.entityId,
      count: entry.count,
      share: total === 0 ? 0 : entry.count / total,
      rank: index + 1,
    }));
    const own = ranked.find((entry) => entry.kind === 'own') ?? null;
    const body: BrandLeadersResponse = {
      data: ranked.slice(0, limit),
      meta: { measure, total, ranked: ranked.length, own, coverage: { ...COVERAGE } },
    };
    return HttpResponse.json(body);
  }),
];
