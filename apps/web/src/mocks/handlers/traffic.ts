import { HttpResponse, type HttpHandler } from 'msw';

import { projectCaller } from './access';
import { isOneOf, queryError } from './rules';
import { trafficAnswer, type TrafficGroupBy } from '../ga4-traffic';
import { integrationWorld, liveIntegrations } from '../integrations-state';
import { invalid, mock, problem } from '../respond';
import { shiftIsoDate, validateDateWindow } from '../serp-views';
import type { ValidationItem } from '@/lib/api/types';
import { formatIsoDate } from '@/lib/format';

/**
 * `GET {P}/fp/traffic` (19 section 3.10): the visits of the project's GA4 property, every channel. The project is
 * connected when the browser linked a GA4 property to it on the integrations page (the mocks keep that in a cookie),
 * so the page can be walked from "not connected" to its figures; the figures come from ../ga4-traffic.ts.
 */

const P = '/api/v1/workspaces/{workspace_id}/projects/{project_id}';
const ALLOWED = ['from', 'to', 'group_by', 'limit'];
const DEFAULT_DAYS = 28;
const MAX_DAYS = 92;
const GROUPS = ['channel', 'source', 'landing_page'] as const;
const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 25;

export const trafficHandlers: HttpHandler[] = [
  mock('get', `${P}/fp/traffic`, ({ request, cookies, params }) => {
    const caller = projectCaller(request, cookies, params.workspace_id, params.project_id, {
      permission: 'data:read',
      query: ALLOWED,
    });
    if (caller instanceof Response) return caller;
    const { url } = caller;
    const errors: ValidationItem[] = [];
    const groupParam = url.searchParams.get('group_by') ?? 'channel';
    const groupBy: TrafficGroupBy = isOneOf(groupParam, GROUPS) ? groupParam : 'channel';
    if (!isOneOf(groupParam, GROUPS)) errors.push(queryError('group_by', 'enum', `Allowed: ${GROUPS.join(', ')}.`));
    const limitParam = url.searchParams.get('limit');
    const limit = limitParam === null ? DEFAULT_LIMIT : Number(limitParam);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
      errors.push(queryError('limit', 'range', `A whole number from 1 to ${String(MAX_LIMIT)}.`));
    }
    const now = Date.now();
    const zone = caller.project.timezone;
    const today = formatIsoDate(new Date(now).toISOString(), zone);
    const toParam = url.searchParams.get('to');
    const window = validateDateWindow(
      url.searchParams.get('from') ?? shiftIsoDate(toParam ?? today, 1 - DEFAULT_DAYS),
      toParam,
      now,
      zone,
      MAX_DAYS,
    );
    if ('error' in window) errors.push(window.error);
    if (errors.length > 0) return invalid(request, errors);
    if ('problem' in window) {
      return problem(request, 'window_too_large', {
        detail: `A request covers at most ${String(MAX_DAYS)} days.`,
        limit_days: MAX_DAYS,
      });
    }
    // Pushed to `errors` above and answered; this narrows the type
    if ('error' in window) return invalid(request, [window.error]);
    const { firstDate: from, lastDate: to } = window.range;
    const connected = liveIntegrations(integrationWorld(cookies)).some(
      (row) => row.kind === 'ga4' && row.projectId === caller.project.project_id,
    );
    return HttpResponse.json(trafficAnswer({ from, to, groupBy, limit, timezone: zone, connected, today, now }));
  }),
];
