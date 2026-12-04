import type { DomainRole, FanoutEngine, FanoutFilters, FanoutOwnState } from './types';
import { apiQuery, type ApiQueryOptions } from '@/lib/api/query';
import {
  pathsApiV1WorkspacesWorkspace_idProjectsProject_idAiFanoutPromptsGetParametersQuerySortValues as PROMPT_SORTS,
  pathsApiV1WorkspacesWorkspace_idProjectsProject_idAiFanoutQueriesGetParametersQuerySortValues as QUERY_SORTS,
  pathsApiV1WorkspacesWorkspace_idProjectsProject_idAiRetrievalResultsGetParametersQuerySortValues as RETRIEVAL_SORTS,
} from '@/lib/api/schema';
import type { SourceScope } from '@/lib/citations/types';

/**
 * The reads of the fan-out queries (docs/ai-visibility/contracts/sources-additions.md). Each is `apiQuery` options,
 * used as `useQuery({ ...query, placeholderData: keepPreviousData })`. Every key starts with the project and `ai`,
 * so `refreshPrompts` and `aiKey` reach them, and a value left out of the request is left out of the key.
 */

const FANOUT = '/api/v1/workspaces/{workspace_id}/projects/{project_id}/ai/fanout-queries' as const;
const P = '/api/v1/workspaces/{workspace_id}/projects/{project_id}/ai' as const;
const FANOUT_DETAIL = `${P}/fanout-queries/detail` as const;
const FANOUT_PROMPTS = `${P}/fanout-prompts` as const;
const FANOUT_ANSWERS = `${P}/fanout-answers` as const;
const FANOUT_OVERVIEW = `${P}/fanout-overview` as const;
const RETRIEVAL = `${P}/retrieval-results` as const;
const ENGINES = '/api/v1/workspaces/{workspace_id}/projects/{project_id}/engines' as const;

/** The fewest answers a query is listed for, when nothing else is chosen (the route's own default). */
export const DEFAULT_MIN_SUPPORT = 2;
/** The whole numbers the route takes for `min_support`. */
export const MIN_SUPPORT_RANGE = { min: 1, max: 1000 } as const;
/** The most rows one page holds (`422` above it). */
export const PAGE_MAX = 200;
/** The rows read of the period before the window, to tell the queries that are new in it. */
export const PREVIOUS_LIMIT = PAGE_MAX;

/** The most answers one page of `fanoutAnswersQuery` holds (`422` above it). */
export const ANSWERS_PAGE_MAX = 50;

/** A read named an engine that does not show the queries it issues: the route answers `422 engine_has_no_fanout`. */
export class EngineNotExposedError extends Error {
  readonly engine: FanoutEngine['engine_code'];

  constructor(engine: FanoutEngine['engine_code']) {
    super(`${engine} does not expose fan-out, so no read may name it`);
    this.name = 'EngineNotExposedError';
    this.engine = engine;
  }
}

export interface FanoutReadOptions {
  /** The fewest answers a query is listed for. */
  minSupport: number;
  /** The rows asked for, at most `PAGE_MAX`. */
  limit: number;
  /** Rows to skip; 0 is not sent. */
  offset?: number;
  /** Ask for the topic terms of each row (`include=topics`). */
  topics?: boolean;
}

export interface FanoutListOptions extends FanoutReadOptions {
  /** As the route takes it, `-` for descending; a value the route does not know is left out (its default order). */
  sort?: string;
  /** A substring of the normalized text; blank is left out. */
  search?: string;
  /** Keep the queries whose answers never retrieved your site (`none`), retrieved but never cited it, or cited it. */
  own?: FanoutOwnState;
  /** `include=retrieval`: `own_state`, `own_retrieved`, `own_cited`, `pages_retrieved` on each row. */
  retrieval?: boolean;
  /** `include=weeks`: the answers of each week on each row, aligned with `meta.weeks`. */
  weeks?: boolean;
}

/** A page of a list read: the rows asked for and where to start. */
interface PageOptions {
  limit: number;
  /** 0 is not sent. */
  offset?: number;
}

type ScopeInit = {
  path: { workspace_id: string; project_id: string };
  query: {
    from: string;
    to: string;
    'filter[engine_code_in]': [FanoutEngine['engine_code']];
    'filter[prompt_id]'?: string;
    'filter[term]'?: string;
    include_branded?: true;
  };
};

/** What every read shares: the project, the window and the one engine; a scope value left unset is not sent. */
function scopeInit(scope: SourceScope, filters: FanoutFilters): ScopeInit {
  if (!filters.engine.exposes_fanout) throw new EngineNotExposedError(filters.engine.engine_code);
  return {
    path: { workspace_id: scope.workspaceId, project_id: scope.projectId },
    query: {
      from: filters.from,
      to: filters.to,
      'filter[engine_code_in]': [filters.engine.engine_code],
      ...(filters.promptId === undefined ? {} : { 'filter[prompt_id]': filters.promptId }),
      ...(filters.term === undefined ? {} : { 'filter[term]': filters.term }),
      ...(filters.includeBranded === true ? { include_branded: true as const } : {}),
    },
  };
}

const offsetOf = (offset: number | undefined): { offset?: number } =>
  offset === undefined || offset === 0 ? {} : { offset };
const searchOf = (search: string | undefined): { q?: string } => {
  const text = search?.trim() ?? '';
  return text === '' ? {} : { q: text };
};
const sortOf = <Sort extends string>(known: readonly Sort[], sort: string | undefined): { sort?: Sort } => {
  const found = known.find((candidate) => candidate === sort);
  return found === undefined ? {} : { sort: found };
};

/**
 * `GET {P}/ai/fanout-queries`: the queries one engine issued, most answers first. The engine is always named, and
 * only an engine that exposes fan-out can be: this throws `EngineNotExposedError` for any other, so a screen that
 * forgets to filter the engines fails in its first test instead of at the server. Without `include` and the page
 * parameters the route answers exactly as it did before the page existed.
 */
export function fanoutQuery(
  scope: SourceScope,
  filters: FanoutFilters,
  { minSupport, limit, offset, topics, sort, search, own, retrieval, weeks }: FanoutListOptions,
): ApiQueryOptions<typeof FANOUT> {
  const base = scopeInit(scope, filters);
  const include = [
    ...(topics === true ? ['topics' as const] : []),
    ...(retrieval === true ? ['retrieval' as const] : []),
    ...(weeks === true ? ['weeks' as const] : []),
  ];
  return apiQuery(FANOUT, {
    params: {
      path: base.path,
      query: {
        ...base.query,
        min_support: minSupport,
        limit,
        ...offsetOf(offset),
        ...(include.length === 0 ? {} : { include }),
        ...sortOf(QUERY_SORTS, sort),
        ...searchOf(search),
        ...(own === undefined ? {} : { 'filter[own]': own }),
        ...(filters.country === undefined ? {} : { 'filter[country_iso]': filters.country }),
      },
    },
  });
}

/**
 * `GET {P}/ai/fanout-queries/detail`: one query, by the normalized text a list row carries. `404` when no counted
 * answer in the window issued it.
 */
export function fanoutDetailQuery(
  scope: SourceScope,
  filters: FanoutFilters,
  normalizedText: string,
): ApiQueryOptions<typeof FANOUT_DETAIL> {
  const base = scopeInit(scope, filters);
  return apiQuery(FANOUT_DETAIL, {
    params: {
      path: base.path,
      query: {
        ...base.query,
        normalized_text: normalizedText,
        ...(filters.country === undefined ? {} : { 'filter[country_iso]': filters.country }),
      },
    },
  });
}

/** `GET {P}/ai/fanout-prompts`: one row per prompt with answers in the window. */
export function fanoutPromptsQuery(
  scope: SourceScope,
  filters: FanoutFilters,
  { sort, search, limit, offset }: PageOptions & { sort?: string; search?: string },
): ApiQueryOptions<typeof FANOUT_PROMPTS> {
  const base = scopeInit(scope, filters);
  const text = search?.trim() ?? '';
  return apiQuery(FANOUT_PROMPTS, {
    params: {
      path: base.path,
      query: {
        ...base.query,
        limit,
        ...offsetOf(offset),
        ...sortOf(PROMPT_SORTS, sort),
        ...(text === '' ? {} : { 'filter[q]': text }),
        ...(filters.country === undefined ? {} : { 'filter[country_iso]': filters.country }),
      },
    },
  });
}

/** `GET {P}/ai/fanout-answers`: the answers of one prompt, newest first, at most `ANSWERS_PAGE_MAX` a page. */
export function fanoutAnswersQuery(
  scope: SourceScope,
  filters: FanoutFilters & { promptId: string },
  { limit, offset }: PageOptions,
): ApiQueryOptions<typeof FANOUT_ANSWERS> {
  if (limit > ANSWERS_PAGE_MAX) throw new RangeError(`A page of answers holds at most ${String(ANSWERS_PAGE_MAX)}`);
  const base = scopeInit(scope, filters);
  return apiQuery(FANOUT_ANSWERS, {
    params: { path: base.path, query: { ...base.query, limit, ...offsetOf(offset) } },
  });
}

export interface RetrievalOptions extends PageOptions {
  /** Group the retrieved pages by domain or list each page. */
  level: 'domain' | 'page';
  /** Keep one domain role. */
  role?: DomainRole;
  /** Keep what was retrieved and cited in no answer (`filter[cited]=never`). */
  neverCited?: boolean;
  sort?: string;
  search?: string;
}

/** `GET {P}/ai/retrieval-results`: the domains or pages the answers retrieved. */
export function retrievalQuery(
  scope: SourceScope,
  filters: FanoutFilters,
  { level, role, neverCited, sort, search, limit, offset }: RetrievalOptions,
): ApiQueryOptions<typeof RETRIEVAL> {
  const base = scopeInit(scope, filters);
  return apiQuery(RETRIEVAL, {
    params: {
      path: base.path,
      query: {
        ...base.query,
        level,
        limit,
        ...offsetOf(offset),
        ...(role === undefined ? {} : { 'filter[domain_role]': [role] }),
        ...(neverCited === true ? { 'filter[cited]': 'never' as const } : {}),
        ...sortOf(RETRIEVAL_SORTS, sort),
        ...searchOf(search),
      },
    },
  });
}

/** `GET {P}/ai/fanout-overview`: the totals, the weeks, the histogram, the platforms, the added words and the brands. */
export function fanoutOverviewQuery(
  scope: SourceScope,
  filters: FanoutFilters,
): ApiQueryOptions<typeof FANOUT_OVERVIEW> {
  const base = scopeInit(scope, filters);
  return apiQuery(FANOUT_OVERVIEW, { params: { path: base.path, query: base.query } });
}

/** `GET {P}/engines`: the project's engines with `exposes_fanout`. The same key the Citations screen reads, so it is one request. */
export const projectEnginesQuery = (scope: SourceScope): ApiQueryOptions<typeof ENGINES> =>
  apiQuery(ENGINES, { params: { path: { workspace_id: scope.workspaceId, project_id: scope.projectId } } });
