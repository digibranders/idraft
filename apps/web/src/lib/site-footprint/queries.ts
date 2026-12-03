import { mutationOptions, queryOptions, type QueryClient } from '@tanstack/react-query';

import { BROWSER_CLIENT_OPTIONS, createTypedClient, unwrap } from '@/lib/api/client';
import { projectKey, queryKey, type QueryKey } from '@/lib/api/keys';
import type {
  AddBrandBody,
  FootprintBrand,
  FootprintBrandList,
  FootprintCompetition,
  FootprintFirstParty,
  FootprintOverview,
  FootprintPageDetail,
  FootprintPageList,
  FootprintPromptDetail,
  FootprintPromptList,
  PagesScope,
  PlatformChoice,
  RefreshBody,
  RefreshEstimate,
  SiteFootprintSettings,
  SiteFootprintSettingsPatch,
} from './types';

/**
 * The reads and writes of the Site footprint page (WP-78 section 3), one factory per route. The routes are not in the
 * generated schema yet, so `Paths` below describes them for openapi-fetch; when `pnpm gen:api` has them, `Paths` goes
 * and `./types.ts` re-exports `Schemas[...]`. Every key follows the path of the request under the project and carries the
 * brand, so a brand change never shows another brand's numbers. A value equal to its default (the own site, All platforms)
 * is left out of the key and the request, as the URL leaves it out.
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
export const SETTINGS = `${P}/settings` as const;

type ProjectPath = { workspace_id: string; project_id: string };
type Reply<Body, Status extends number = 200> = {
  [S in Status]: { headers: Record<string, never>; content: { 'application/json': Body } };
};
interface Get<Query, Body, Path = ProjectPath> {
  parameters: { query?: Query; header?: never; path: Path; cookie?: never };
  requestBody?: never;
  responses: Reply<Body>;
}
interface Paths {
  [OVERVIEW]: { get: Get<ScopeQuery, FootprintOverview> };
  [PAGES]: { get: Get<ScopeQuery & ListQuery & { scope?: PagesScope }, FootprintPageList> };
  [PAGE]: { get: Get<ScopeQuery, FootprintPageDetail, ProjectPath & { page_id: string }> };
  [PROMPTS]: { get: Get<ScopeQuery & ListQuery, FootprintPromptList> };
  [PROMPT]: { get: Get<ScopeQuery, FootprintPromptDetail, ProjectPath & { answer_id: string }> };
  [COMPETITION]: { get: Get<ScopeQuery, FootprintCompetition> };
  [FIRST_PARTY]: { get: Get<{ brand?: string }, FootprintFirstParty> };
  [REFRESH_ESTIMATE]: { get: Get<{ brand?: string }, RefreshEstimate> };
  [REFRESH]: {
    post: {
      parameters: { query?: never; header?: never; path: ProjectPath; cookie?: never };
      requestBody: { content: { 'application/json': RefreshBody } };
      responses: Reply<{ brand: string; state: 'queued' }, 202>;
    };
  };
  [SETTINGS]: {
    get: Get<never, SiteFootprintSettings>;
    patch: {
      parameters: { query?: never; header?: never; path: ProjectPath; cookie?: never };
      requestBody: { content: { 'application/json': SiteFootprintSettingsPatch } };
      responses: Reply<SiteFootprintSettings>;
    };
  };
  [BRANDS]: {
    get: Get<never, FootprintBrandList>;
    post: {
      parameters: { query?: never; header?: never; path: ProjectPath; cookie?: never };
      requestBody: { content: { 'application/json': AddBrandBody } };
      responses: Reply<FootprintBrand, 201>;
    };
    delete: {
      parameters: { query: { domain: string }; header?: never; path: ProjectPath; cookie?: never };
      requestBody?: never;
      responses: { 204: { headers: Record<string, never>; content?: never } };
    };
  };
}

const client = createTypedClient<Paths>(BROWSER_CLIENT_OPTIONS);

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
type ListQuery = { q?: string; sort?: string; offset?: number; limit?: number };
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

export const overviewQuery = (project: FootprintProject, scope: ScopeQuery) => {
  const query = scopeParams(scope);
  return queryOptions({
    queryKey: queryKey(OVERVIEW, pathOf(project), query),
    queryFn: ({ signal }) => unwrap(client.GET(OVERVIEW, { params: { path: pathOf(project), query }, signal })),
  });
};

export type PagesParams = ScopeQuery & { scope: PagesScope; q: string; sort: string; offset?: number };
const listParams = (params: { q: string; sort: string; offset?: number | undefined }): ListQuery => ({
  ...(params.q === '' ? {} : { q: params.q }),
  sort: params.sort,
  ...(params.offset === undefined || params.offset === 0 ? {} : { offset: params.offset }),
  limit: PAGE_SIZE,
});

export const pagesQuery = (project: FootprintProject, params: PagesParams) => {
  const query = {
    ...scopeParams(params),
    ...listParams(params),
    ...(params.scope === 'own' ? {} : { scope: params.scope }),
  };
  return queryOptions({
    queryKey: queryKey(PAGES, pathOf(project), query),
    queryFn: ({ signal }) => unwrap(client.GET(PAGES, { params: { path: pathOf(project), query }, signal })),
  });
};

/** One page of the Pages list from `offset`, for the infinite list of the Pages tab. */
export const readPages = (
  project: FootprintProject,
  params: PagesParams,
  offset: number,
  signal: AbortSignal,
): Promise<FootprintPageList> =>
  unwrap(
    client.GET(PAGES, {
      params: {
        path: pathOf(project),
        query: {
          ...scopeParams(params),
          ...listParams({ ...params, offset }),
          ...(params.scope === 'own' ? {} : { scope: params.scope }),
        },
      },
      signal,
    }),
  );

export const pageQuery = (project: FootprintProject, scope: ScopeQuery, pageId: string) => {
  const query = scopeParams(scope);
  const path = { ...pathOf(project), page_id: pageId };
  return queryOptions({
    queryKey: queryKey(PAGE, path, query),
    queryFn: ({ signal }) => unwrap(client.GET(PAGE, { params: { path, query }, signal })),
  });
};

export type PromptsParams = ScopeQuery & { q: string; sort: string; offset?: number };
export const promptsQuery = (project: FootprintProject, params: PromptsParams) => {
  const query = { ...scopeParams(params), ...listParams(params) };
  return queryOptions({
    queryKey: queryKey(PROMPTS, pathOf(project), query),
    queryFn: ({ signal }) => unwrap(client.GET(PROMPTS, { params: { path: pathOf(project), query }, signal })),
  });
};

/** One page of the Prompts list from `offset`, for the infinite list of the Prompts tab. */
export const readPrompts = (
  project: FootprintProject,
  params: PromptsParams,
  offset: number,
  signal: AbortSignal,
): Promise<FootprintPromptList> =>
  unwrap(
    client.GET(PROMPTS, {
      params: { path: pathOf(project), query: { ...scopeParams(params), ...listParams({ ...params, offset }) } },
      signal,
    }),
  );

export const promptQuery = (project: FootprintProject, scope: ScopeQuery, answerId: string) => {
  const query = scopeParams(scope);
  const path = { ...pathOf(project), answer_id: answerId };
  return queryOptions({
    queryKey: queryKey(PROMPT, path, query),
    queryFn: ({ signal }) => unwrap(client.GET(PROMPT, { params: { path, query }, signal })),
  });
};

export const competitionQuery = (project: FootprintProject, scope: ScopeQuery) => {
  const query = scopeParams(scope);
  return queryOptions({
    queryKey: queryKey(COMPETITION, pathOf(project), query),
    queryFn: ({ signal }) => unwrap(client.GET(COMPETITION, { params: { path: pathOf(project), query }, signal })),
  });
};

/** First-party reports take the brand only: platform means nothing to Search Console and Bing. */
export const firstPartyQuery = (project: FootprintProject, brand: string | undefined) => {
  const query = brand === undefined ? {} : { brand };
  return queryOptions({
    queryKey: queryKey(FIRST_PARTY, pathOf(project), query),
    queryFn: ({ signal }) => unwrap(client.GET(FIRST_PARTY, { params: { path: pathOf(project), query }, signal })),
  });
};

export const refreshEstimateQuery = (project: FootprintProject, brand: string | undefined) => {
  const query = brand === undefined ? {} : { brand };
  return queryOptions({
    queryKey: queryKey(REFRESH_ESTIMATE, pathOf(project), query),
    queryFn: ({ signal }) => unwrap(client.GET(REFRESH_ESTIMATE, { params: { path: pathOf(project), query }, signal })),
    // A price is read when the dialog opens and is never reused from an earlier look
    staleTime: 0,
    gcTime: 0,
  });
};

export const brandsQuery = (project: FootprintProject) =>
  queryOptions({
    queryKey: queryKey(BRANDS, pathOf(project)),
    queryFn: ({ signal }) => unwrap(client.GET(BRANDS, { params: { path: pathOf(project) }, signal })),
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
    mutationFn: (body: AddBrandBody) => unwrap(client.POST(BRANDS, { params: { path: pathOf(project) }, body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKey(BRANDS, pathOf(project)) }),
  });

export const removeBrandMutation = (project: FootprintProject, queryClient: QueryClient) =>
  mutationOptions({
    mutationFn: (domain: string) =>
      unwrap(client.DELETE(BRANDS, { params: { path: pathOf(project), query: { domain } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKey(BRANDS, pathOf(project)) }),
  });

export const settingsQuery = (project: FootprintProject) =>
  queryOptions({
    queryKey: queryKey(SETTINGS, pathOf(project)),
    queryFn: ({ signal }) => unwrap(client.GET(SETTINGS, { params: { path: pathOf(project) }, signal })),
  });

/** Switches the paid read on or off. The page is read again: its state is `disabled` while the switch is off. */
export const updateSettingsMutation = (project: FootprintProject, queryClient: QueryClient) =>
  mutationOptions({
    mutationFn: (body: SiteFootprintSettingsPatch) =>
      unwrap(client.PATCH(SETTINGS, { params: { path: pathOf(project) }, body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: footprintKey(project) }),
  });
