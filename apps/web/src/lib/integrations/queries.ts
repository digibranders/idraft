import { apiAllPagesQuery, apiMutation, type ApiQueryOptions } from '@/lib/api/query';

/**
 * The properties linked to a project (19 section 3.10), read by the Integrations page and by every screen that
 * says when its Search Console or GA4 numbers were synced. One query key, so they share one answer.
 */

const INTEGRATIONS = '/api/v1/workspaces/{workspace_id}/projects/{project_id}/integrations' as const;
const SYNC = `${INTEGRATIONS}/{integration_id}/sync` as const;

/** The workspace and the project whose properties are read. */
export interface IntegrationScope {
  workspaceId: string;
  projectId: string;
}

/** Both products, switched off properties included. Read again whenever it is asked for. */
export const integrationsQuery = (scope: IntegrationScope): ApiQueryOptions<typeof INTEGRATIONS> => ({
  ...apiAllPagesQuery(INTEGRATIONS, (integration) => integration.integration_id, {
    params: { path: { workspace_id: scope.workspaceId, project_id: scope.projectId } },
  }),
  staleTime: 0,
});

/** Asks for a sync of one property; the answer is the property with `refresh.state` `pending`. */
export const SYNC_NOW = apiMutation('post', SYNC);
