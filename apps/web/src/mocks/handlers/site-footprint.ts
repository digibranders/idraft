import { HttpResponse, type HttpHandler } from 'msw';

import { projectCaller } from './access';
import { canonicalHost, offsetPaging, queryError } from './rules';
import { ADDED_LIMIT, ESTIMATE_USD, OWN_SITE, READS, SEED_BRANDS, type SeedBrand } from '../site-footprint-fixture';
import { footprintEnabled, setFootprintEnabled } from '../site-footprint-state';
import {
  money,
  wireCompetitor,
  wireDomain,
  wireEstimate,
  wireFirstParty,
  wireOverview,
  wireOwner,
  wirePage,
  wirePrompt,
} from '../site-footprint-wire';
import {
  PAGE_SORTS,
  PROMPT_SORTS,
  availabilityOf,
  competitionOf,
  matches,
  overviewOf,
  pageDetailOf,
  pageRows,
  platformsOf,
  promptDetailOf,
  promptRows,
  sortRows,
  strip as stripOf,
} from '../site-footprint-model';
import { invalid, mock, problem } from '../respond';
import { PLATFORM_CHOICES, type PlatformChoice } from '@/lib/site-footprint/types';
import type { Schemas } from '@/lib/api/types';
import type { Permission } from '@/lib/permissions/permissions';
import type { ValidationItem } from '@/lib/api/types';

/**
 * WP-79: the Site footprint routes (WP-78 section 3) on the stored reads of ../site-footprint-fixture.ts. Every answer is
 * typed by the generated schema (the wire encoders of ../site-footprint-wire.ts), so a contract change breaks these mocks at
 * compile time. The request is checked in the API's order: 401, 404, 403, 422.
 *
 * The list of brands and the reads under way are kept in memory, like the preview keeps them in localStorage;
 * `resetFootprintMock` puts them back (tests). A page state can be forced with `mock_state` (mock only): `disabled`,
 * `no_market`, `market_unavailable`, `no_read` or `reading`.
 */

const P = '/api/v1/workspaces/{workspace_id}/projects/{project_id}/ai/site-footprint';
const SHARED = ['brand', 'platform', 'mock_state'];
type State = Schemas['FootprintOverview']['state'];
const FORCED: readonly State[] = ['disabled', 'no_market', 'market_unavailable', 'no_read', 'reading'];
const MAX_QUERY = 200;

let brands: SeedBrand[] = [...SEED_BRANDS];
/** Brands with a read queued or running. */
let active = new Set<string>();
export function resetFootprintMock(): void {
  brands = [...SEED_BRANDS];
  active = new Set();
  setFootprintEnabled(true);
}

type Params = Readonly<Partial<Record<string, string | readonly string[]>>>;
const single = (value: string | readonly string[] | undefined): string => (typeof value === 'string' ? value : '');

interface Scope {
  brand: string;
  platform: PlatformChoice;
  forced: State | null;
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

const REASON: Readonly<Record<State, string | null>> = {
  ready: null,
  disabled: 'Site footprint is off for this project.',
  no_market: 'The project needs a website and a default location and language.',
  market_unavailable: 'The data source has no Google AI Overview answers for this market.',
  no_read: 'This brand has not been read yet.',
  reading: 'A read is under way.',
};

/** The state of a brand's page: a forced one, else the API's order: off, no read yet, a read under way, ready. */
const stateOf = (scope: Scope): State =>
  scope.forced ??
  (!footprintEnabled()
    ? 'disabled'
    : READS[scope.brand] !== undefined
      ? 'ready'
      : active.has(scope.brand)
        ? 'reading'
        : 'no_read');

const refOf = (brand: string): Schemas['FootprintBrandRef'] => ({
  domain: brand,
  kind: brands.find((entry) => entry.domain === brand)?.kind ?? 'added',
});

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

const PAGE_SORT_KEY: Readonly<Record<string, string>> = { page: 'path' };
const PROMPT_SORT_KEY: Readonly<Record<string, string>> = { pages: 'pages_cited', prompt: 'query' };
/** The API's sort names (`-answers`, `page`, ...) as the counting model names its keys. */
const modelSort = (sort: string, names: Readonly<Record<string, string>>): string => {
  const desc = sort.startsWith('-');
  const name = desc ? sort.slice(1) : sort;
  return `${desc ? '-' : ''}${names[name] ?? name}`;
};
const PAGE_SORT_NAMES = ['answers', 'volume', 'last_seen', 'page'];
const PROMPT_SORT_NAMES = ['volume', 'last_seen', 'pages', 'prompt'];

export const siteFootprintHandlers: HttpHandler[] = [
  mock('get', P, ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'data:read', SHARED);
    if (caller instanceof Response) return caller;
    const errors: ValidationItem[] = [];
    const scope = scopeOf(caller.url, errors);
    if (errors.length > 0) return invalid(request, errors);
    const state = stateOf(scope);
    const read = READS[scope.brand];
    const view = read !== undefined && state === 'ready' ? overviewOf(read, scope.platform) : null;
    return HttpResponse.json(
      wireOverview({
        brand: refOf(scope.brand),
        platform: scope.platform,
        state,
        reason: view?.state_reason ?? REASON[state],
        knownAnswers: knownAnswers(scope.brand),
        availability: availabilityOf(),
        read,
        view,
      }),
    );
  }),

  mock('get', `${P}/pages`, ({ request, cookies, params }) => {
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
    if (!PAGE_SORT_NAMES.includes(sort.replace(/^-/, ''))) {
      errors.push(
        queryError('sort', 'enum', `Allowed: ${PAGE_SORT_NAMES.join(', ')}, each with an optional - before it.`),
      );
    }
    const paging = offsetPaging(caller.url);
    if (Array.isArray(paging)) errors.push(...paging);
    if (errors.length > 0 || Array.isArray(paging) || (own !== 'own' && own !== 'cited-with'))
      return invalid(request, errors);
    const read = READS[scope.brand];
    const ready = read !== undefined && stateOf(scope) === 'ready';
    const rows = !ready
      ? []
      : sortRows(
          pageRows(read, scope.platform, own === 'own').filter((row) =>
            matches(`${row.path} ${row.title} ${row.domain}`, q.trim()),
          ),
          modelSort(sort, PAGE_SORT_KEY),
          PAGE_SORTS,
        );
    return HttpResponse.json({
      data: rows.slice(paging.offset, paging.offset + paging.limit).map(wirePage),
      page: { offset: paging.offset, limit: paging.limit, total: rows.length },
      meta: {
        answers: ready ? stripOf(read, scope.platform).answers : 0,
        brand: refOf(scope.brand),
        scope: own,
        // The other list for the same platform and brand, whatever the search says
        other_total: ready ? pageRows(read, scope.platform, own !== 'own').length : null,
      },
    });
  }),

  mock('get', `${P}/pages/{page_id}`, ({ request, cookies, params }) => {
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
      : HttpResponse.json({ page: wirePage(detail.page), prompts: detail.prompts.map(wirePrompt) });
  }),

  mock('get', `${P}/prompts`, ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'data:read', [...SHARED, 'q', 'sort', 'offset', 'limit']);
    if (caller instanceof Response) return caller;
    const errors: ValidationItem[] = [];
    const scope = scopeOf(caller.url, errors);
    const q = caller.url.searchParams.get('q') ?? '';
    if (q.length > MAX_QUERY)
      errors.push(queryError('q', 'string_too_long', `At most ${String(MAX_QUERY)} characters.`));
    const sort = caller.url.searchParams.get('sort') ?? '-volume';
    if (!PROMPT_SORT_NAMES.includes(sort.replace(/^-/, ''))) {
      errors.push(
        queryError('sort', 'enum', `Allowed: ${PROMPT_SORT_NAMES.join(', ')}, each with an optional - before it.`),
      );
    }
    const paging = offsetPaging(caller.url);
    if (Array.isArray(paging)) errors.push(...paging);
    if (errors.length > 0 || Array.isArray(paging)) return invalid(request, errors);
    const read = READS[scope.brand];
    const ready = read !== undefined && stateOf(scope) === 'ready';
    const rows = !ready
      ? []
      : sortRows(
          promptRows(read, scope.platform).filter((row) => matches(row.query, q.trim())),
          modelSort(sort, PROMPT_SORT_KEY),
          PROMPT_SORTS,
        );
    return HttpResponse.json({
      data: rows.slice(paging.offset, paging.offset + paging.limit).map(wirePrompt),
      page: { offset: paging.offset, limit: paging.limit, total: rows.length },
      meta: {
        answers: ready ? stripOf(read, scope.platform).answers : 0,
        brand: refOf(scope.brand),
        scope: 'own',
        other_total: null,
      },
    });
  }),

  mock('get', `${P}/prompts/{answer_id}`, ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'data:read', SHARED);
    if (caller instanceof Response) return caller;
    const errors: ValidationItem[] = [];
    const scope = scopeOf(caller.url, errors);
    if (errors.length > 0) return invalid(request, errors);
    const read = READS[scope.brand];
    const detail = read === undefined ? null : promptDetailOf(read, scope.platform, single(params.answer_id));
    return detail === null
      ? problem(request, 'not_found', { detail: 'No such answer.' })
      : HttpResponse.json({
          prompt: wirePrompt(detail.prompt),
          excerpt: detail.excerpt,
          sources: detail.sources.map((source) => ({
            url: source.url,
            title: source.title,
            domain: source.domain,
            owner: wireOwner(source.owner),
          })),
        });
  }),

  mock('get', `${P}/competition`, ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'data:read', SHARED);
    if (caller instanceof Response) return caller;
    const errors: ValidationItem[] = [];
    const scope = scopeOf(caller.url, errors);
    if (errors.length > 0) return invalid(request, errors);
    const read = READS[scope.brand];
    const body =
      read !== undefined && stateOf(scope) === 'ready' && platformsOf(scope.platform).length > 0
        ? competitionOf(read, scope.platform)
        : { competitors: [], co_domains: [] };
    return HttpResponse.json({
      brand: refOf(scope.brand),
      competitors: body.competitors.map(wireCompetitor),
      co_domains: body.co_domains.map(wireDomain),
    });
  }),

  mock('get', `${P}/first-party`, ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'data:read', ['brand', 'platform', 'mock_state']);
    if (caller instanceof Response) return caller;
    const errors: ValidationItem[] = [];
    const scope = scopeOf(caller.url, errors);
    if (errors.length > 0) return invalid(request, errors);
    return HttpResponse.json(wireFirstParty(refOf(scope.brand)));
  }),

  mock('get', `${P}/refresh-estimate`, ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'runs:trigger', ['brand']);
    if (caller instanceof Response) return caller;
    const errors: ValidationItem[] = [];
    const scope = scopeOf(caller.url, errors);
    if (errors.length > 0) return invalid(request, errors);
    return HttpResponse.json(wireEstimate(refOf(scope.brand)));
  }),

  mock('post', `${P}/refresh`, async ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'runs:trigger', []);
    if (caller instanceof Response) return caller;
    const body = await request.json();
    const brand = body.brand ?? OWN_SITE;
    if (!brands.some((entry) => entry.domain === brand))
      return problem(request, 'not_found', { detail: 'The brand is not on the list.' });
    if (Number(body.confirm_estimate_usd) !== ESTIMATE_USD) {
      return problem(request, 'estimate_changed', {
        detail: `The estimate is now ${money(ESTIMATE_USD)} dollars.`,
        estimate_usd: money(ESTIMATE_USD),
      });
    }
    const created = !active.has(brand);
    active.add(brand);
    return HttpResponse.json({ created, read_id: `read-${brand}` }, { status: 202 });
  }),

  mock('get', `${P}/brands`, ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'data:read', []);
    if (caller instanceof Response) return caller;
    return HttpResponse.json({
      data: brands.map(({ domain, kind }) => brandRow(domain, kind)),
      added: brands.filter((entry) => entry.kind === 'added').length,
      limit: ADDED_LIMIT,
    });
  }),

  mock('post', `${P}/brands`, async ({ request, cookies, params }) => {
    const caller = start(request, cookies, params, 'projects:write', []);
    if (caller instanceof Response) return caller;
    const body = await request.json();
    const domain = canonicalHost(body.domain);
    if (domain === null || !domain.includes('.')) {
      return problem(request, 'invalid_brand', { detail: 'Not a host name or an http(s) URL.' });
    }
    if (domain === OWN_SITE || brands.some((entry) => entry.domain === domain))
      return problem(request, 'brand_already_listed', { detail: 'The site is already listed.' });
    if (brands.filter((entry) => entry.kind === 'added').length >= ADDED_LIMIT) {
      return problem(request, 'brand_limit_reached', { detail: `At most ${String(ADDED_LIMIT)} sites can be added.` });
    }
    brands = [...brands, { domain, kind: 'added' }];
    return HttpResponse.json(brandRow(domain, 'added'), { status: 201 });
  }),

  mock('delete', `${P}/brands`, ({ request, cookies, params }) => {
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

function brandRow(domain: string, kind: SeedBrand['kind']): Schemas['FootprintBrandRow'] {
  const read = READS[domain];
  return {
    domain,
    kind,
    state: read === undefined ? 'no_read' : 'ready',
    answers: read === undefined ? knownAnswers(domain) : stripOf(read, 'all').answers,
    last_read_at: read === undefined ? null : `${read.fetched}T09:00:00Z`,
  };
}
