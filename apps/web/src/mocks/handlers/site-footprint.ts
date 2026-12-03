import { http, HttpResponse, type HttpHandler } from 'msw';

import { projectCaller } from './access';
import { canonicalHost, offsetPaging, queryError } from './rules';
import {
  ADDED_LIMIT,
  BUDGET_CAP_USD,
  BUDGET_LEFT_USD,
  ESTIMATE_USD,
  OWN_SITE,
  READS,
  SEARCH_CONSOLE_SAMPLE,
  SEED_BRANDS,
  type SeedBrand,
} from '../site-footprint-fixture';
import {
  PAGE_SORTS,
  PROMPT_SORTS,
  availabilityOf,
  competitionOf,
  matches,
  marketOf,
  overviewOf,
  pageDetailOf,
  pageRows,
  platformsOf,
  promptDetailOf,
  promptRows,
  sortRows,
} from '../site-footprint-model';
import { invalid, mswPath, problem } from '../respond';
import {
  PLATFORM_CHOICES,
  type FootprintBrand,
  type FootprintState,
  type PlatformChoice,
} from '@/lib/site-footprint/types';
import type { Permission } from '@/lib/permissions/permissions';
import type { ValidationItem } from '@/lib/api/types';

/**
 * WP-79: the Site footprint routes (WP-78 section 3) on the stored reads of ../site-footprint-fixture.ts. The routes are
 * not in the generated schema yet, so these handlers use MSW's `http` directly; they move to the typed `mock()` once
 * `pnpm gen:api` has the routes. The request is checked in the API's order: 401, 404, 403, 422.
 *
 * The list of brands and the active read are kept in memory, like the preview keeps them in localStorage; `resetFootprintMock`
 * puts them back (tests). A page state can be forced with `mock_state` (handler only): `disabled`, `market_unavailable`,
 * `no_read` or `failed`.
 */

const P = '/api/v1/workspaces/{workspace_id}/projects/{project_id}/ai/site-footprint';
const SHARED = ['brand', 'platform', 'mock_state'];
const FORCED: readonly FootprintState[] = ['disabled', 'market_unavailable', 'no_read', 'failed'];
const PAGE_SORT_KEYS = Object.keys(PAGE_SORTS);
const PROMPT_SORT_KEYS = Object.keys(PROMPT_SORTS);
const MAX_QUERY = 200;

let brands: SeedBrand[] = [...SEED_BRANDS];
/** Brands with a read queued or running. */
let active = new Set<string>();
/** The project setting of the paid read (WP-79 D-7); on, so the page shows data. */
let enabled = true;

export function resetFootprintMock(): void {
  brands = [...SEED_BRANDS];
  active = new Set();
  enabled = true;
}

type Params = Readonly<Partial<Record<string, string | readonly string[]>>>;
const single = (value: string | readonly string[] | undefined): string => (typeof value === 'string' ? value : '');

interface Scope {
  brand: string;
  platform: PlatformChoice;
  forced: FootprintState | null;
}

/** `brand`, `platform` and `mock_state`, or their errors. `brand` must be one on the list, so no one reads an arbitrary domain. */
function scopeOf(url: URL, errors: ValidationItem[]): Scope {
  const brand = (url.searchParams.get('brand') ?? OWN_SITE).toLowerCase();
  if (!brands.some((entry) => entry.domain === brand)) {
    errors.push(queryError('brand', 'unknown_brand', 'The brand is not on the list of this project.'));
  }
  const rawPlatform = url.searchParams.get('platform') ?? 'all';
  const platform = PLATFORM_CHOICES.find((choice) => choice === rawPlatform) ?? 'all';
  if (!PLATFORM_CHOICES.some((choice) => choice === rawPlatform)) {
    errors.push(queryError('platform', 'enum', `Allowed: ${PLATFORM_CHOICES.join(', ')}.`));
  }
  const rawState = url.searchParams.get('mock_state');
  const forced = FORCED.find((state) => state === rawState) ?? null;
  return { brand, platform, forced };
}

const reason = (state: FootprintState): string | null =>
  ({
    ready: null,
    disabled: 'Site footprint is switched off for this project.',
    market_unavailable: 'The data provider has no answers for this project market.',
    no_read: 'This brand has not been read yet.',
    failed: 'The last read failed: the provider did not answer in time.',
  })[state];

/** The state of a brand's page: a forced one, else `no_read` for a brand without a read. */
const stateOf = (scope: Scope): FootprintState =>
  scope.forced ?? (!enabled ? 'disabled' : READS[scope.brand] === undefined ? 'no_read' : 'ready');

/** The count the own site's competitor comparison already holds for a tracked competitor without a read. */
const knownAnswers = (brand: string): number | null => {
  const own = READS[OWN_SITE];
  return own?.competitors.find(([domain]) => domain === brand)?.[1] ?? null;
};

/** Every route's start: the caller checks in the API's order, with a query parameter the route lacks a 422. */
const start = (
  request: Request,
  cookies: Readonly<Record<string, string>>,
  params: Params,
  permission: Permission,
  allowed: readonly string[],
) =>
  projectCaller(request, cookies, params.workspace_id, params.project_id, {
    permission,
    query: allowed,
  });

export const siteFootprintHandlers: HttpHandler[] = [
  http.get(mswPath(P), ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'data:read', SHARED);
    if (caller instanceof Response) return caller;
    const errors: ValidationItem[] = [];
    const scope = scopeOf(caller.url, errors);
    if (errors.length > 0) return invalid(request, errors);
    const state = stateOf(scope);
    const read = READS[scope.brand];
    const base =
      read !== undefined && state === 'ready'
        ? overviewOf(read, scope.platform)
        : {
            platform: scope.platform,
            state,
            state_reason: reason(state),
            market: marketOf(scope.platform),
            availability: availabilityOf(),
            strip: null,
            sample: null,
            trend: [],
            source_mix: null,
            source_mix_by_platform: null,
            sections: [],
            demand_bands: [],
            last_seen_months: [],
            answers_by_platform: [],
            coverage: [],
            last_read: null,
            top_pages: [],
            co_domains: [],
            top_prompts: [],
          };
    return HttpResponse.json({ ...base, brand: scope.brand, known_answers: knownAnswers(scope.brand) });
  }),

  http.get(mswPath(`${P}/pages`), ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'data:read', [...SHARED, 'scope', 'q', 'sort', 'offset', 'limit']);
    if (caller instanceof Response) return caller;
    const errors: ValidationItem[] = [];
    const scope = scopeOf(caller.url, errors);
    const own = caller.url.searchParams.get('scope') ?? 'own';
    if (own !== 'own' && own !== 'cited-with') errors.push(queryError('scope', 'enum', 'Allowed: own, cited-with.'));
    const q = caller.url.searchParams.get('q') ?? '';
    if (q.length > MAX_QUERY)
      errors.push(queryError('q', 'string_too_long', `At most ${String(MAX_QUERY)} characters.`));
    const sort = caller.url.searchParams.get('sort') ?? '-answers';
    if (!PAGE_SORT_KEYS.includes(sort.replace(/^-/, ''))) {
      errors.push(
        queryError('sort', 'enum', `Allowed: ${PAGE_SORT_KEYS.join(', ')}, each with an optional - before it.`),
      );
    }
    const paging = offsetPaging(caller.url);
    if (Array.isArray(paging)) errors.push(...paging);
    if (errors.length > 0 || Array.isArray(paging)) return invalid(request, errors);
    const read = READS[scope.brand];
    const rows =
      read === undefined || stateOf(scope) !== 'ready'
        ? []
        : sortRows(
            pageRows(read, scope.platform, own === 'own').filter((row) =>
              matches(`${row.path} ${row.title} ${row.domain}`, q.trim()),
            ),
            sort,
            PAGE_SORTS,
          );
    return HttpResponse.json({
      data: rows.slice(paging.offset, paging.offset + paging.limit),
      page: { offset: paging.offset, limit: paging.limit, total: rows.length },
      scope: own,
      // The other list for the same platform and brand, whatever the search says
      other_total:
        read === undefined || stateOf(scope) !== 'ready' ? null : pageRows(read, scope.platform, own !== 'own').length,
    });
  }),

  http.get(mswPath(`${P}/pages/:page_id`), ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'data:read', SHARED);
    if (caller instanceof Response) return caller;
    const errors: ValidationItem[] = [];
    const scope = scopeOf(caller.url, errors);
    if (errors.length > 0) return invalid(request, errors);
    const read = READS[scope.brand];
    const detail =
      read === undefined ? null : pageDetailOf(read, scope.platform, decodeURIComponent(single(params.page_id)));
    return detail === null
      ? problem(request, 'not_found', { detail: 'No answer cites this page.' })
      : HttpResponse.json(detail);
  }),

  http.get(mswPath(`${P}/prompts`), ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'data:read', [...SHARED, 'q', 'sort', 'offset', 'limit']);
    if (caller instanceof Response) return caller;
    const errors: ValidationItem[] = [];
    const scope = scopeOf(caller.url, errors);
    const q = caller.url.searchParams.get('q') ?? '';
    if (q.length > MAX_QUERY)
      errors.push(queryError('q', 'string_too_long', `At most ${String(MAX_QUERY)} characters.`));
    const sort = caller.url.searchParams.get('sort') ?? '-volume';
    if (!PROMPT_SORT_KEYS.includes(sort.replace(/^-/, ''))) {
      errors.push(
        queryError('sort', 'enum', `Allowed: ${PROMPT_SORT_KEYS.join(', ')}, each with an optional - before it.`),
      );
    }
    const paging = offsetPaging(caller.url);
    if (Array.isArray(paging)) errors.push(...paging);
    if (errors.length > 0 || Array.isArray(paging)) return invalid(request, errors);
    const read = READS[scope.brand];
    const rows =
      read === undefined || stateOf(scope) !== 'ready'
        ? []
        : sortRows(
            promptRows(read, scope.platform).filter((row) => matches(row.query, q.trim())),
            sort,
            PROMPT_SORTS,
          );
    return HttpResponse.json({
      data: rows.slice(paging.offset, paging.offset + paging.limit),
      page: { offset: paging.offset, limit: paging.limit, total: rows.length },
    });
  }),

  http.get(mswPath(`${P}/prompts/:answer_id`), ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'data:read', SHARED);
    if (caller instanceof Response) return caller;
    const errors: ValidationItem[] = [];
    const scope = scopeOf(caller.url, errors);
    if (errors.length > 0) return invalid(request, errors);
    const read = READS[scope.brand];
    const detail = read === undefined ? null : promptDetailOf(read, scope.platform, single(params.answer_id));
    return detail === null ? problem(request, 'not_found', { detail: 'No such answer.' }) : HttpResponse.json(detail);
  }),

  http.get(mswPath(`${P}/competition`), ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'data:read', SHARED);
    if (caller instanceof Response) return caller;
    const errors: ValidationItem[] = [];
    const scope = scopeOf(caller.url, errors);
    if (errors.length > 0) return invalid(request, errors);
    const state = stateOf(scope);
    const read = READS[scope.brand];
    const body =
      read !== undefined && state === 'ready' && platformsOf(scope.platform).length > 0
        ? competitionOf(read, scope.platform)
        : { competitors: [], co_domains: [] };
    return HttpResponse.json({
      brand: scope.brand,
      platform: scope.platform,
      state,
      state_reason: reason(state),
      ...body,
    });
  }),

  http.get(mswPath(`${P}/first-party`), ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'data:read', ['brand', 'mock_state']);
    if (caller instanceof Response) return caller;
    const errors: ValidationItem[] = [];
    const scope = scopeOf(caller.url, errors);
    if (errors.length > 0) return invalid(request, errors);
    const checked = '2026-12-03T09:00:00Z';
    return HttpResponse.json({
      brand: scope.brand,
      state: scope.brand === OWN_SITE ? 'ok' : 'own_site_only',
      search_console: {
        state: 'connected',
        checked_at: checked,
        reason: null,
        report: SEARCH_CONSOLE_SAMPLE,
      },
      bing: { state: 'not_connected', checked_at: checked, reason: null, report: null },
    });
  }),

  http.get(mswPath(`${P}/refresh-estimate`), ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'runs:trigger', ['brand']);
    if (caller instanceof Response) return caller;
    const errors: ValidationItem[] = [];
    const scope = scopeOf(caller.url, errors);
    if (errors.length > 0) return invalid(request, errors);
    return HttpResponse.json({
      brand: scope.brand,
      estimate_usd: ESTIMATE_USD,
      budget_left_usd: BUDGET_LEFT_USD,
      active: active.has(scope.brand),
    });
  }),

  http.post(mswPath(`${P}/refresh`), async ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'runs:trigger', []);
    if (caller instanceof Response) return caller;
    const body: unknown = await request.json().catch(() => null);
    const brand =
      typeof body === 'object' && body !== null && 'brand' in body && typeof body.brand === 'string'
        ? body.brand
        : OWN_SITE;
    const confirmed =
      typeof body === 'object' && body !== null && 'confirm_estimate_usd' in body
        ? body.confirm_estimate_usd
        : undefined;
    if (!brands.some((entry) => entry.domain === brand))
      return problem(request, 'not_found', { detail: 'The brand is not on the list.' });
    if (typeof confirmed !== 'number' || confirmed !== ESTIMATE_USD) {
      return problem(request, 'estimate_changed', {
        detail: 'The estimate changed; confirm the new amount.',
        estimate_usd: ESTIMATE_USD,
        budget_left_usd: BUDGET_LEFT_USD,
      });
    }
    if (active.has(brand))
      return problem(request, 'crawl_in_progress', { detail: 'A read of this brand is under way.' });
    active.add(brand);
    return HttpResponse.json({ brand, state: 'queued' }, { status: 202 });
  }),

  http.get(mswPath(`${P}/settings`), ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'data:read', []);
    if (caller instanceof Response) return caller;
    return HttpResponse.json({ enabled, monthly_cap_usd: BUDGET_CAP_USD, spent_usd: BUDGET_CAP_USD - BUDGET_LEFT_USD });
  }),

  http.patch(mswPath(`${P}/settings`), async ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'projects:write', []);
    if (caller instanceof Response) return caller;
    const body: unknown = await request.json().catch(() => null);
    if (typeof body !== 'object' || body === null || !('enabled' in body) || typeof body.enabled !== 'boolean') {
      return invalid(request, [
        { location: 'body', path: 'enabled', code: 'bool_type', message: 'Input should be a valid boolean' },
      ]);
    }
    enabled = body.enabled;
    return HttpResponse.json({ enabled, monthly_cap_usd: BUDGET_CAP_USD, spent_usd: BUDGET_CAP_USD - BUDGET_LEFT_USD });
  }),

  http.get(mswPath(`${P}/brands`), ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'data:read', []);
    if (caller instanceof Response) return caller;
    const data: FootprintBrand[] = brands.map(({ domain, kind }) => ({
      domain,
      kind,
      has_read: READS[domain] !== undefined,
      last_read_at: READS[domain] === undefined ? null : `${READS[domain].fetched}T09:00:00Z`,
      known_answers: READS[domain] === undefined ? knownAnswers(domain) : null,
    }));
    return HttpResponse.json({
      data,
      added: brands.filter((entry) => entry.kind === 'added').length,
      limit: ADDED_LIMIT,
    });
  }),

  http.post(mswPath(`${P}/brands`), async ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'projects:write', []);
    if (caller instanceof Response) return caller;
    const body: unknown = await request.json().catch(() => null);
    const raw =
      typeof body === 'object' && body !== null && 'domain' in body && typeof body.domain === 'string'
        ? body.domain
        : '';
    const domain = canonicalHost(raw);
    if (domain === null || !domain.includes('.')) {
      return invalid(request, [
        { location: 'body', path: 'domain', code: 'invalid_domain', message: 'Not a host name or an http(s) URL.' },
      ]);
    }
    if (domain === OWN_SITE) return problem(request, 'duplicate', { detail: 'This is the own site of the project.' });
    if (brands.some((entry) => entry.domain === domain))
      return problem(request, 'duplicate', { detail: 'The brand is already on the list.' });
    if (brands.filter((entry) => entry.kind === 'added').length >= ADDED_LIMIT) {
      return problem(request, 'brand_limit', { detail: `At most ${String(ADDED_LIMIT)} brands can be added.` });
    }
    brands = [...brands, { domain, kind: 'added' }];
    return HttpResponse.json(
      { domain, kind: 'added', has_read: false, last_read_at: null, known_answers: null } satisfies FootprintBrand,
      { status: 201 },
    );
  }),

  http.delete(mswPath(`${P}/brands`), ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'projects:write', ['domain']);
    if (caller instanceof Response) return caller;
    const domain = caller.url.searchParams.get('domain') ?? '';
    if (!brands.some((entry) => entry.domain === domain && entry.kind === 'added')) {
      return problem(request, 'not_found', { detail: 'No added brand has this domain.' });
    }
    brands = brands.filter((entry) => entry.domain !== domain);
    return new HttpResponse(null, { status: 204 });
  }),
];
