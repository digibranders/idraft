import { HttpResponse, type HttpHandler } from 'msw';

import { projectCaller, type ProjectCaller } from './access';
import { termSubtree } from './citations-model';
import { offsetPageOf, offsetPaging, queryError, unknownQuery, uuidError } from './rules';
import { fanoutWorldOf, type World, type WorldAnswer } from '../data/fanout-page';
import {
  answerRows,
  answersIn,
  metaOf,
  normalizeText,
  overviewOf,
  promptRows,
  queryDetail,
  retrievalMeta,
  retrievalRows,
  type Platforms,
  type ReadScope,
} from '../data/fanout-page-reads';
import { invalid, mock, problem } from '../respond';
import { ENGINE_CODES, ENGINE_FACTS } from '../prompt-fixtures';
import { shiftIsoDate, validateDateWindow } from '../serp-views';
import {
  pathsApiV1WorkspacesWorkspace_idProjectsProject_idAiFanoutPromptsGetParametersQuerySortValues as PROMPT_SORTS,
  pathsApiV1WorkspacesWorkspace_idProjectsProject_idAiRetrievalResultsGetParametersQuerySortValues as RETRIEVAL_SORTS,
} from '@/lib/api/schema';
import type { EngineCode, ValidationItem } from '@/lib/api/types';
import { formatIsoDate } from '@/lib/format';

/**
 * The routes of the Fan-out queries page that the AI overview mock did not have: detail, prompts, answers,
 * retrieval-results and overview, answered from the world of ../data/fanout-page.ts. The list route
 * `ai/fanout-queries` stays in ./ai-overview.ts, where WP-33 wrote it; a request that carries a parameter of the
 * page (`sort`, `q`, `filter[own]`, `include=retrieval|weeks`) is answered there from the same world, so the list,
 * the detail and the overview agree. Every project but Eventus has an empty world: zero answers, null means.
 */

const P = '/api/v1/workspaces/{workspace_id}/projects/{project_id}/ai';
const DEFAULT_DAYS = 28;
const MAX_DAYS = 92;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const COUNTRY = /^[A-Z]{2}$/;
const ANSWERS_MAX = 50;
const SCOPE_PARAMS = [
  'from',
  'to',
  'filter[engine_code_in]',
  'filter[prompt_id]',
  'filter[term]',
  'include_branded',
] as const;
const ROLES = ['own', 'competitor', 'third_party'] as const;

type Role = (typeof ROLES)[number];

const isEngine = (value: string): value is EngineCode => ENGINE_CODES.some((code) => code === value);
const isRole = (value: string): value is Role => ROLES.some((role) => role === value);

/** The values of a comma list or of repeated parameters. */
const listOf = (url: URL, name: string): string[] =>
  url.searchParams
    .getAll(name)
    .flatMap((value) => value.split(','))
    .filter((value) => value !== '');

interface Context {
  caller: ProjectCaller;
  world: World;
  scope: ReadScope;
  platforms: Platforms;
  answers: WorldAnswer[];
  url: URL;
}

type Params = Readonly<Partial<Record<string, string | readonly string[]>>>;
type Build = (context: Context, errors: ValidationItem[]) => Response | null;

/**
 * The request of every page route, in the API's order (401, 404, 403, 422): the scope parameters they share, then the
 * ones of the route, whose own checks `build` reports in `errors`. `build` answers, or returns `null` after it
 * reported an error.
 */
function read(
  request: Request,
  cookies: Readonly<Record<string, string>>,
  params: Params,
  own: readonly string[],
  build: Build,
  country = false,
): Response {
  const caller = projectCaller(request, cookies, params.workspace_id, params.project_id, {
    permission: 'data:read',
    query: [...new Set(new URL(request.url).searchParams.keys())],
  });
  if (caller instanceof Response) return caller;
  const { url } = caller;
  const errors = unknownQuery(url, [...SCOPE_PARAMS, ...(country ? ['filter[country_iso]'] : []), ...own]);
  const now = Date.now();
  const zone = caller.project.timezone;
  const toParam = url.searchParams.get('to');
  const anchor =
    toParam !== null && ISO_DATE.test(toParam) ? toParam : formatIsoDate(new Date(now).toISOString(), zone);
  const window = validateDateWindow(
    url.searchParams.get('from') ?? shiftIsoDate(anchor, 1 - DEFAULT_DAYS),
    toParam,
    now,
    zone,
    MAX_DAYS,
  );
  if ('error' in window) errors.push(window.error);
  const named = listOf(url, 'filter[engine_code_in]');
  named.forEach((code, place) => {
    if (!isEngine(code))
      errors.push(
        queryError(`filter[engine_code_in].${String(place)}`, 'enum', `Allowed: ${ENGINE_CODES.join(', ')}.`),
      );
    else if (!ENGINE_FACTS[code].exposes_fanout)
      errors.push(queryError('filter[engine_code_in]', 'engine_has_no_fanout', `${code} does not show its searches.`));
  });
  const promptId = url.searchParams.get('filter[prompt_id]');
  const termId = url.searchParams.get('filter[term]');
  for (const [value, name] of [
    [promptId, 'filter[prompt_id]'],
    [termId, 'filter[term]'],
  ] as const) {
    if (value !== null)
      errors.push(...uuidError(value, name).map((item) => queryError(item.path, item.code, item.message)));
  }
  const countryIso = url.searchParams.get('filter[country_iso]');
  if (countryIso !== null && !COUNTRY.test(countryIso)) {
    errors.push(
      queryError('filter[country_iso]', 'string_pattern_mismatch', "String should match pattern '^[A-Z]{2}$'"),
    );
  }
  const branded = url.searchParams.get('include_branded');
  if (branded !== null && branded !== 'true' && branded !== 'false') {
    errors.push(queryError('include_branded', 'bool_parsing', 'Input should be a valid boolean'));
  }
  const response =
    'range' in window && errors.length === 0
      ? build(buildContext(caller, window.range, named, promptId, termId, countryIso, branded === 'true', now), errors)
      : null;
  if (response !== null) return response;
  if ('problem' in window && errors.length === 0) {
    return problem(request, 'window_too_large', {
      detail: `A request covers at most ${String(MAX_DAYS)} days.`,
      limit_days: MAX_DAYS,
    });
  }
  return invalid(request, errors);
}

function buildContext(
  caller: ProjectCaller,
  range: { firstDate: string; lastDate: string },
  named: readonly string[],
  promptId: string | null,
  termId: string | null,
  country: string | null,
  includeBranded: boolean,
  now: number,
): Context {
  const world = fanoutWorldOf(caller.project.project_id, now);
  const asked = named.filter(isEngine);
  const scope: ReadScope = {
    from: range.firstDate,
    to: range.lastDate,
    promptId,
    termIds: termId === null ? null : termSubtree(caller.world.terms, termId),
    country,
    includeBranded,
  };
  const platforms: Platforms = {
    engineCodes: ['chatgpt_web'],
    enginesWithout: asked.length > 0 ? [] : world.engines.filter((code) => code !== 'chatgpt_web'),
    timezone: caller.project.timezone,
  };
  return { caller, world, scope, platforms, answers: answersIn(world, scope, platforms), url: caller.url };
}

/** A `sort` of the route, or its error; `fallback` when left out. */
function sortOf(url: URL, known: readonly string[], fallback: string, errors: ValidationItem[]): string {
  const sort = url.searchParams.get('sort');
  if (sort === null) return fallback;
  if (!known.includes(sort)) errors.push(queryError('sort', 'enum', `Allowed: ${known.join(', ')}.`));
  return sort;
}

export const fanoutHandlers: HttpHandler[] = [
  mock('get', `${P}/fanout-queries/detail`, ({ request, cookies, params }) =>
    read(
      request,
      cookies,
      params,
      ['normalized_text'],
      ({ world, answers, scope, platforms, url }, errors) => {
        const text = url.searchParams.get('normalized_text');
        if (text === null || text === '') {
          errors.push(queryError('normalized_text', 'missing', 'Field required'));
          return null;
        }
        const detail = queryDetail(world, answers, scope, normalizeText(text));
        return detail === null
          ? problem(request, 'not_found', { detail: 'No counted answer issued this fan-out query.' })
          : HttpResponse.json({ data: detail, meta: metaOf(answers, scope, platforms) });
      },
      true,
    ),
  ),

  mock('get', `${P}/fanout-prompts`, ({ request, cookies, params }) =>
    read(
      request,
      cookies,
      params,
      ['sort', 'filter[q]', 'offset', 'limit'],
      ({ world, answers, scope, platforms, url }, errors) => {
        const sort = sortOf(url, PROMPT_SORTS, '-answers_with_fanout', errors);
        const paging = offsetPaging(url);
        if (Array.isArray(paging)) errors.push(...paging);
        if (errors.length > 0 || Array.isArray(paging)) return null;
        const rows = promptRows(world, answers, url.searchParams.get('filter[q]') ?? '', sort);
        return HttpResponse.json({ ...offsetPageOf(rows, paging), meta: metaOf(answers, scope, platforms) });
      },
      true,
    ),
  ),

  mock('get', `${P}/fanout-answers`, ({ request, cookies, params }) =>
    read(request, cookies, params, ['offset', 'limit'], ({ world, answers, scope, platforms, url }, errors) => {
      if (scope.promptId === null) errors.push(queryError('filter[prompt_id]', 'missing', 'Field required'));
      const paging = offsetPaging(url);
      if (Array.isArray(paging)) errors.push(...paging);
      else if (paging.limit > ANSWERS_MAX)
        errors.push(queryError('limit', 'value_error', `Use a whole number from 1 to ${String(ANSWERS_MAX)}.`));
      if (errors.length > 0 || Array.isArray(paging)) return null;
      // An unknown prompt is an empty page, not a 404
      return HttpResponse.json({
        ...offsetPageOf(answerRows(world, answers), paging),
        meta: metaOf(answers, scope, platforms),
      });
    }),
  ),

  mock('get', `${P}/retrieval-results`, ({ request, cookies, params }) =>
    read(
      request,
      cookies,
      params,
      ['level', 'filter[domain_role]', 'filter[cited]', 'q', 'sort', 'offset', 'limit'],
      ({ world, answers, scope, platforms, url }, errors) => {
        const level = url.searchParams.get('level') ?? 'domain';
        if (level !== 'domain' && level !== 'page') errors.push(queryError('level', 'enum', 'Allowed: domain, page.'));
        const roles = listOf(url, 'filter[domain_role]');
        roles.forEach((role, place) => {
          if (!isRole(role))
            errors.push(queryError(`filter[domain_role].${String(place)}`, 'enum', `Allowed: ${ROLES.join(', ')}.`));
        });
        const cited = url.searchParams.get('filter[cited]');
        if (cited !== null && cited !== 'never') errors.push(queryError('filter[cited]', 'enum', 'Allowed: never.'));
        const sort = sortOf(url, RETRIEVAL_SORTS, '-retrieved', errors);
        const paging = offsetPaging(url);
        if (Array.isArray(paging)) errors.push(...paging);
        if (errors.length > 0 || Array.isArray(paging) || (level !== 'domain' && level !== 'page')) return null;
        const rows = retrievalRows(world, answers, {
          level,
          roles: roles.filter(isRole),
          neverCited: cited === 'never',
          q: url.searchParams.get('q') ?? '',
          sort,
        });
        return HttpResponse.json({
          ...offsetPageOf(rows, paging),
          meta: retrievalMeta(answers, scope, platforms, level),
        });
      },
    ),
  ),

  mock('get', `${P}/fanout-overview`, ({ request, cookies, params }) =>
    read(request, cookies, params, [], ({ world, answers, scope, platforms }) =>
      HttpResponse.json(overviewOf(world, answers, scope, platforms)),
    ),
  ),
];
