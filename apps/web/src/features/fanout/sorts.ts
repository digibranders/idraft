import type { FanoutTab } from './tabs';
import {
  pathsApiV1WorkspacesWorkspace_idProjectsProject_idAiFanoutPromptsGetParametersQuerySortValues as PROMPT_SORTS,
  pathsApiV1WorkspacesWorkspace_idProjectsProject_idAiFanoutQueriesGetParametersQuerySortValues as QUERY_SORTS,
  pathsApiV1WorkspacesWorkspace_idProjectsProject_idAiRetrievalResultsGetParametersQuerySortValues as RETRIEVAL_SORTS,
} from '@/lib/api/schema';

const keysOf = (values: readonly string[]): readonly string[] => [
  ...new Set(values.map((value) => value.replace(/^-/, ''))),
];

/** The sort keys each tab takes, without the `-`, as the routes list them. The Overview does not sort. */
export const SORTS: Readonly<Record<FanoutTab, readonly string[]>> = {
  overview: [],
  queries: keysOf(QUERY_SORTS),
  prompts: keysOf(PROMPT_SORTS),
  pages: keysOf(RETRIEVAL_SORTS),
};
