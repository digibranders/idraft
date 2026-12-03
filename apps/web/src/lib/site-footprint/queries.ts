import { mutationOptions, queryOptions, type QueryClient } from '@tanstack/react-query';

import { BROWSER_CLIENT_OPTIONS, createTypedClient, unwrap } from '@/lib/api/client';
import { projectKey, queryKey, type QueryKey } from '@/lib/api/keys';
import type { paths } from '@/lib/api/schema';
import {
  pathsApiV1WorkspacesWorkspace_idProjectsProject_idAiSiteFootprintPagesGetParametersQuerySortValues as PAGE_SORTS,
  pathsApiV1WorkspacesWorkspace_idProjectsProject_idAiSiteFootprintPromptsGetParametersQuerySortValues as PROMPT_SORTS,
} from '@/lib/api/schema';
import type { AddBrandBody, FootprintBrand, PagesScope, PlatformChoice, RefreshBody } from './types';
import {
  brandListOf,
  brandOf,
  competitionOf,
  estimateOf,
  firstPartyOf,
  overviewOf,
  pageDetailOf,
  pageListOf,
  promptDetailOf,
  promptListOf,
  unknownLocationCodes,
  type LocationNames,
} from './wire';

/**
 * The reads and writes of the Site footprint page (WP-78 section 3), one factory per route, typed by the generated
 * schema: a response is decoded to the page's view models in `./wire.ts`. Every key follows the path of the request under
 * the project and carries the brand, so a brand change never shows another brand's numbers. A value equal to its default
 * (the own site, All platforms) is left out of the key and the request, as the URL leaves it out.
 */

const P = '/api/v1/workspaces/{workspace_id}/projects/{project_id}/ai/site-footprint' as const;
export const OVERVIEW = P;
export const PAGES = `${P}/pages` as const;
export const PAGE = `${P}/pages/{page_id}` as const;
export const PROMPTS = `${P}/prompts` as const;
export const PROMPT = `${P}/prompts/{answer_id}` as const;
export const COMPETITION = `${P}/competition` as const;
export const FIRST_PARTY = `${P}/first-party` as const;
export const REFRESH_ESTIMATE = `${P}/refresh-estimate` as const;
export const REFRESH = `${P}/refresh` as const;
export const BRANDS = `${P}/brands` as const;
const PROJECT = '/api/v1/workspaces/{workspace_id}/projects/{project_id}' as const;

type ProjectPath = { workspace_id: string; project_id: string };

const client = createTypedClient<paths>(BROWSER_CLIENT_OPTIONS);

export interface FootprintProject {
  workspaceId: string;
  projectId: string;
}
const pathOf = (project: FootprintProject): ProjectPath => ({
  workspace_id: project.workspaceId,
  project_id: project.projectId,
});

/** The brand the page opens on when the URL names none: the project's own site, which the API takes as the default. */
export type ScopeQuery = {
  /** A brand's domain; left out for the project's own site. */
  brand?: string;
  /** Left out for All platforms. */
  platform?: PlatformChoice;
};
type ListQuery = { q?: string; offset?: number; limit?: number };
/** What the request sends of a scope: a default is not sent, so the key and the URL agree. */
const scopeParams = (scope: ScopeQuery): ScopeQuery => ({
  ...(scope.brand === undefined ? {} : { brand: scope.brand }),
  ...(scope.platform === undefined || scope.platform === 'all' ? {} : { platform: scope.platform }),
});

/** Rows a list read asks for. */
export const PAGE_SIZE = 50;

/** The key of everything the page holds for the project, for invalidating all of it (a read finished, a brand changed). */
export const footprintKey = (project: FootprintProject): QueryKey => [
  ...projectKey(project.workspaceId, project.projectId),
  'ai',
  'site-footprint',
];

export type PagesParams = ScopeQuery & { scope: PagesScope; q: string; sort: string; offset?: number };
export type PromptsParams = ScopeQuery & { q: string; sort: string; offset?: number };

const PAGE_SORT_DEFAULT = '-answers';
const PROMPT_SORT_DEFAULT = '-volume';
const pageSortOf = (sort: string): (typeof PAGE_SORTS)[number] =>
  PAGE_SORTS.find((known) => known === sort) ?? PAGE_SORT_DEFAULT;
const promptSortOf = (sort: string): (typeof PROMPT_SORTS)[number] =>
  PROMPT_SORTS.find((known) => known === sort) ?? PROMPT_SORT_DEFAULT;

const listParams = (params: { q: string; offset?: number | undefined }): ListQuery => ({
  ...(params.q === '' ? {} : { q: params.q }),
  ...(params.offset === undefined || params.offset === 0 ? {} : { offset: params.offset }),
  limit: PAGE_SIZE,
});
const pagesParamsOf = (params: PagesParams, offset?: number) => ({
  ...scopeParams(params),
  ...listParams({ ...params, offset: offset ?? params.offset }),
  sort: pageSortOf(params.sort),
  ...(params.scope === 'own' ? {} : { scope: params.scope }),
});
const promptsParamsOf = (params: PromptsParams, offset?: number) => ({
  ...scopeParams(params),
  ...listParams({ ...params, offset: offset ?? params.offset }),
  sort: promptSortOf(params.sort),
});

/** The rows the Overview cards show: the pages cited most, the prompts of most demand. */
const CARD_ROWS = 6;
/** The sites of the "Cited in the same answers" card. */
const DOMAIN_ROWS = 8;

/**
 * The Overview of a scope: the overview route, and, once there is a read, the pages, the sites cited alongside and the
 * prompts that its cards list. The project's default location is asked only for a market the page cannot name by itself.
 */
export const overviewQuery = (project: FootprintProject, scope: ScopeQuery) => {
  const query = scopeParams(scope);
  const path = pathOf(project);
  return queryOptions({
    queryKey: queryKey(OVERVIEW, path, query),
    queryFn: async ({ signal }) => {
      const wire = await unwrap(client.GET(OVERVIEW, { params: { path, query }, signal }));
      const ready = wire.state === 'ready';
      const [pages, competition, prompts] = ready
        ? await Promise.all([
            unwrap(
              client.GET(PAGES, {
                params: { path, query: { ...query, sort: PAGE_SORT_DEFAULT, limit: CARD_ROWS } },
                signal,
              }),
            ),
            unwrap(client.GET(COMPETITION, { params: { path, query }, signal })),
            unwrap(
              client.GET(PROMPTS, {
                params: { path, query: { ...query, sort: PROMPT_SORT_DEFAULT, limit: CARD_ROWS } },
                signal,
              }),
            ),
          ])
        : [null, null, null];
      let names: LocationNames = { project: null };
      if (unknownLocationCodes(wire.markets, names).length > 0) {
        const detail = await unwrap(client.GET(PROJECT, { params: { path }, signal }));
        names = {
          project:
            detail.data.default_location === null
              ? null
              : { id: detail.data.default_location.location_id, name: detail.data.default_location.name },
        };
      }
      return overviewOf(
        wire,
        {
          pages: pages?.data ?? [],
          coDomains: competition?.co_domains.filter((row) => row.owner !== 'own').slice(0, DOMAIN_ROWS) ?? [],
          prompts: prompts?.data ?? [],
        },
        names,
      );
    },
  });
};

export const pagesQuery = (project: FootprintProject, params: PagesParams) => {
  const query = pagesParamsOf(params);
  return queryOptions({
    queryKey: queryKey(PAGES, pathOf(project), query),
    queryFn: async ({ signal }) =>
      pageListOf(await unwrap(client.GET(PAGES, { params: { path: pathOf(project), query }, signal }))),
  });
};

/** One page of the Pages list from `offset`, for the infinite list of the Pages tab. */
export const readPages = async (project: FootprintProject, params: PagesParams, offset: number, signal: AbortSignal) =>
  pageListOf(
    await unwrap(
      client.GET(PAGES, { params: { path: pathOf(project), query: pagesParamsOf(params, offset) }, signal }),
    ),
  );

export const pageQuery = (project: FootprintProject, scope: ScopeQuery, pageId: string) => {
  const query = scopeParams(scope);
  const path = { ...pathOf(project), page_id: pageId };
  return queryOptions({
    queryKey: queryKey(PAGE, path, query),
    queryFn: async ({ signal }) => pageDetailOf(await unwrap(client.GET(PAGE, { params: { path, query }, signal }))),
  });
};

export const promptsQuery = (project: FootprintProject, params: PromptsParams) => {
  const query = promptsParamsOf(params);
  return queryOptions({
    queryKey: queryKey(PROMPTS, pathOf(project), query),
    queryFn: async ({ signal }) =>
      promptListOf(await unwrap(client.GET(PROMPTS, { params: { path: pathOf(project), query }, signal }))),
  });
};

/** One page of the Prompts list from `offset`, for the infinite list of the Prompts tab. */
export const readPrompts = async (
  project: FootprintProject,
  params: PromptsParams,
  offset: number,
  signal: AbortSignal,
) =>
  promptListOf(
    await unwrap(
      client.GET(PROMPTS, { params: { path: pathOf(project), query: promptsParamsOf(params, offset) }, signal }),
    ),
  );

export const promptQuery = (project: FootprintProject, scope: ScopeQuery, answerId: string) => {
  const query = scopeParams(scope);
  const path = { ...pathOf(project), answer_id: answerId };
  return queryOptions({
    queryKey: queryKey(PROMPT, path, query),
    queryFn: async ({ signal }) =>
      promptDetailOf(await unwrap(client.GET(PROMPT, { params: { path, query }, signal }))),
  });
};

export const competitionQuery = (project: FootprintProject, scope: ScopeQuery) => {
  const query = scopeParams(scope);
  return queryOptions({
    queryKey: queryKey(COMPETITION, pathOf(project), query),
    queryFn: async ({ signal }) =>
      competitionOf(await unwrap(client.GET(COMPETITION, { params: { path: pathOf(project), query }, signal }))),
  });
};

/** First-party reports take the brand only: platform means nothing to Search Console and Bing. */
export const firstPartyQuery = (project: FootprintProject, brand: string | undefined) => {
  const query = brand === undefined ? {} : { brand };
  return queryOptions({
    queryKey: queryKey(FIRST_PARTY, pathOf(project), query),
    queryFn: async ({ signal }) =>
      firstPartyOf(await unwrap(client.GET(FIRST_PARTY, { params: { path: pathOf(project), query }, signal }))),
  });
};

export const refreshEstimateQuery = (project: FootprintProject, brand: string | undefined) => {
  const query = brand === undefined ? {} : { brand };
  return queryOptions({
    queryKey: queryKey(REFRESH_ESTIMATE, pathOf(project), query),
    queryFn: async ({ signal }) =>
      estimateOf(await unwrap(client.GET(REFRESH_ESTIMATE, { params: { path: pathOf(project), query }, signal }))),
    // A price is read when the dialog opens and is never reused from an earlier look
    staleTime: 0,
    gcTime: 0,
  });
};

export const brandsQuery = (project: FootprintProject) =>
  queryOptions({
    queryKey: queryKey(BRANDS, pathOf(project)),
    queryFn: async ({ signal }) =>
      brandListOf(await unwrap(client.GET(BRANDS, { params: { path: pathOf(project) }, signal }))),
  });

/** Queues a read of a brand with the amount the person confirmed. A stale amount is a 409 `estimate_changed`. */
export const refreshMutation = (project: FootprintProject, queryClient: QueryClient) =>
  mutationOptions({
    mutationFn: (body: RefreshBody) => unwrap(client.POST(REFRESH, { params: { path: pathOf(project) }, body })),
    // The read is queued, not done: the estimate says a read is active, and the list tells which brands are read
    onSuccess: () => queryClient.invalidateQueries({ queryKey: footprintKey(project) }),
  });

export const addBrandMutation = (project: FootprintProject, queryClient: QueryClient) =>
  mutationOptions({
    mutationFn: async (body: AddBrandBody): Promise<FootprintBrand> =>
      brandOf(await unwrap(client.POST(BRANDS, { params: { path: pathOf(project) }, body }))),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKey(BRANDS, pathOf(project)) }),
  });

export const removeBrandMutation = (project: FootprintProject, queryClient: QueryClient) =>
  mutationOptions({
    mutationFn: (domain: string) =>
      unwrap(client.DELETE(BRANDS, { params: { path: pathOf(project), query: { domain } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKey(BRANDS, pathOf(project)) }),
  });
