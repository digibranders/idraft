import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useProductSync } from './use-product-sync';
import type { SyncProduct } from './sync-model';
import type { Integration, Role } from '@/lib/api/types';
import { projectKey } from '@/lib/api/keys';
import { PermissionProvider } from '@/lib/permissions';
import { membershipFactory } from '@/mocks/factories/identity';
import { integrationFactory } from '@/mocks/factories/integrations';
import { MOCK_PROJECTS, MOCK_WORKSPACE } from '@/mocks/fixtures';
import { problem } from '@/mocks/respond';
import { server } from '@/test/msw';
import { renderWithProviders } from '@/test/render';

const [fynix] = MOCK_PROJECTS;
if (fynix === undefined) throw new Error('The fixture projects are missing');
const SCOPE = { workspaceId: MOCK_WORKSPACE.workspace_id, projectId: fynix.project_id };
const LIST = `*/api/v1/workspaces/${SCOPE.workspaceId}/projects/${SCOPE.projectId}/integrations`;
const idle = integrationFactory().refresh;
if (idle === null) throw new Error('The factory makes a synced kind');

/** Answers the project's properties, one answer per read: the last one repeats. Returns how often it was read. */
function serve(...answers: Integration[][]): { reads: () => number } {
  let count = 0;
  server.use(
    http.get(LIST, () => {
      const rows = answers[Math.min(count, answers.length - 1)] ?? [];
      count += 1;
      return HttpResponse.json({ data: rows, page: { offset: 0, limit: 100, total: rows.length } });
    }),
  );
  return { reads: () => count };
}

function Probe({ product }: { product: SyncProduct }): ReactElement {
  const sync = useProductSync(SCOPE, product, 'UTC');
  if (sync === null) return <p>no property</p>;
  return (
    <div>
      <p>{sync.text}</p>
      <p>{sync.busy ? 'busy' : 'free'}</p>
      <p>{sync.note ?? 'no note'}</p>
      <p>{sync.waitReason ?? 'no wait'}</p>
      {sync.onSync === undefined ? null : (
        <button type="button" onClick={sync.onSync}>
          {sync.accessibleLabel}
        </button>
      )}
    </div>
  );
}

const probeAs = (role: Role, product: SyncProduct = 'gsc'): ReactElement => (
  <PermissionProvider membership={membershipFactory(role)}>
    <Probe product={product} />
  </PermissionProvider>
);

const twoHoursAgo = (): string => new Date(Date.now() - 2 * 3_600_000).toISOString();

describe('useProductSync', () => {
  it('is null when the project has no live property of the product', async () => {
    serve([integrationFactory({ status: 'disabled' })]);
    renderWithProviders(probeAs('owner'));

    expect(await screen.findByText('no property')).toBeInTheDocument();
  });

  it('says when the product was synced and offers the sync', async () => {
    serve([integrationFactory({ last_success_at: twoHoursAgo() })]);
    renderWithProviders(probeAs('owner'));

    expect(await screen.findByText('Synced 2h ago')).toBeInTheDocument();
    expect(screen.getByText('free')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sync Search Console now' })).toBeInTheDocument();
  });

  it('asks for the sync, follows it, and reads the project again when it ends', async () => {
    const synced = integrationFactory({ last_success_at: twoHoursAgo() });
    const pending = { ...synced, refresh: { ...idle, state: 'pending' as const } };
    const done = { ...synced, last_success_at: new Date().toISOString() };
    const list = serve([synced], [pending], [done]);
    const asked = vi.fn();
    server.use(
      http.post(`${LIST}/:integrationId/sync`, ({ params }) => {
        asked(params['integrationId']);
        return HttpResponse.json({ data: pending }, { status: 202 });
      }),
    );
    const { user, queryClient } = renderWithProviders(probeAs('owner'));
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    await user.click(await screen.findByRole('button', { name: 'Sync Search Console now' }));

    expect(await screen.findByText('busy')).toBeInTheDocument();
    expect(asked).toHaveBeenCalledWith(synced.integration_id);
    // the property is read again every few seconds until the sync has ended
    await waitFor(() => expect(screen.getByText('free')).toBeInTheDocument(), { timeout: 8000 });
    expect(await screen.findByText('Synced just now')).toBeInTheDocument();
    expect(list.reads()).toBeGreaterThanOrEqual(3);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: projectKey(SCOPE.workspaceId, SCOPE.projectId) });
  }, 12_000);

  it('says why a press was refused', async () => {
    serve([integrationFactory({ last_success_at: twoHoursAgo() })]);
    server.use(
      http.post(`${LIST}/:integrationId/sync`, ({ request }) =>
        problem(request, 'sync_unavailable', { reason: 'reauth_required' }),
      ),
    );
    const { user } = renderWithProviders(probeAs('owner'));

    await user.click(await screen.findByRole('button', { name: 'Sync Search Console now' }));

    expect(await screen.findByText(/Google needs a new sign-in/)).toBeInTheDocument();
  });

  it('waits while the first import is still running', async () => {
    serve([integrationFactory({ refresh: { ...idle, state: 'importing' } })]);
    renderWithProviders(probeAs('owner'));

    expect(await screen.findByText('The first import is still running.')).toBeInTheDocument();
  });

  it('offers no sync to a person who may not start runs', async () => {
    serve([integrationFactory({ last_success_at: twoHoursAgo() })]);
    renderWithProviders(probeAs('viewer'));

    expect(await screen.findByText('Synced 2h ago')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('reads the GA4 property for GA4', async () => {
    serve([integrationFactory({ kind: 'ga4', external_property: 'properties/1', last_success_at: twoHoursAgo() })]);
    renderWithProviders(probeAs('owner', 'ga4'));

    expect(await screen.findByRole('button', { name: 'Sync Google Analytics now' })).toBeInTheDocument();
  });
});
