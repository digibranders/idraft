import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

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

// The real interval is 5 seconds; a short one keeps the polling tests fast and needs no fake timers
vi.mock('./sync-model', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./sync-model')>()),
  SYNC_POLL_MS: 20,
}));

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

function DetailProbe(): ReactElement {
  const sync = useProductSync(SCOPE, 'gsc', 'UTC');
  return <p>{sync === null ? 'no property' : sync.detail}</p>;
}

const twoHoursAgo = (): string => new Date(Date.now() - 2 * 3_600_000).toISOString();
const PROJECT_KEY = projectKey(SCOPE.workspaceId, SCOPE.projectId);
const isProjectWide = ([call]: unknown[]): boolean =>
  JSON.stringify((call as { queryKey?: unknown }).queryKey) === JSON.stringify(PROJECT_KEY);

describe('useProductSync', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('names the fresh day in the tooltip when the property has one', async () => {
    serve([
      integrationFactory({
        last_success_at: twoHoursAgo(),
        refresh: { ...idle, data_through: '2026-11-28', fresh_through: '2026-11-30' },
      }),
    ]);
    renderWithProviders(
      <PermissionProvider membership={membershipFactory('owner')}>
        <DetailProbe />
      </PermissionProvider>,
    );

    expect(
      await screen.findByText(/Final data through .*\. Fresh data through .*, it may still change\./),
    ).toBeInTheDocument();
  });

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
    await waitFor(() => expect(screen.getByText('free')).toBeInTheDocument());
    expect(await screen.findByText('Synced just now')).toBeInTheDocument();
    expect(list.reads()).toBeGreaterThanOrEqual(3);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: PROJECT_KEY });
  });

  it('does not read the whole project on mount, even when the first answer is already pending', async () => {
    const pending = integrationFactory({ last_success_at: twoHoursAgo(), refresh: { ...idle, state: 'pending' } });
    serve([pending]);
    const { queryClient } = renderWithProviders(probeAs('owner'));
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    expect(await screen.findByText('busy')).toBeInTheDocument();

    expect(invalidate.mock.calls.filter(isProjectWide)).toHaveLength(0);
  });

  it('reads the whole project once when a sync ends', async () => {
    const synced = integrationFactory({ last_success_at: twoHoursAgo() });
    const pending = { ...synced, refresh: { ...idle, state: 'pending' as const } };
    const list = serve([pending], [pending], [synced]);
    const { queryClient } = renderWithProviders(probeAs('owner'));
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    expect(await screen.findByText('busy')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('free')).toBeInTheDocument());
    await waitFor(() => expect(list.reads()).toBeGreaterThanOrEqual(4));

    expect(invalidate.mock.calls.filter(isProjectWide)).toHaveLength(1);
  });

  it('shows a sync that ended later as just now, not as a date', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-01T11:00:00Z') });
    const synced = integrationFactory({ last_success_at: twoHoursAgo() });
    const done = { ...synced, last_success_at: '2026-12-01T11:00:04Z' };
    serve([synced], [done]);
    const { user } = renderWithProviders(probeAs('owner'));
    await user.click(await screen.findByRole('button', { name: 'Sync Search Console now' }));
    vi.setSystemTime(new Date('2026-12-01T11:00:05Z'));
    await user.click(await screen.findByRole('button', { name: 'Sync Search Console now' }));

    expect(await screen.findByText('Synced just now')).toBeInTheDocument();
  });

  it('reads a last sync a little ahead of the browser clock as just now', async () => {
    serve([integrationFactory({ last_success_at: new Date(Date.now() + 5000).toISOString() })]);
    renderWithProviders(probeAs('owner'));

    expect(await screen.findByText('Synced just now')).toBeInTheDocument();
  });

  it('lets a refused press that finds a sync under way start following it', async () => {
    const synced = integrationFactory({ last_success_at: twoHoursAgo() });
    const pending = { ...synced, refresh: { ...idle, state: 'pending' as const } };
    serve([synced], [pending], [pending]);
    server.use(http.post(`${LIST}/:integrationId/sync`, ({ request }) => problem(request, 'sync_pending')));
    const { user } = renderWithProviders(probeAs('owner'));

    await user.click(await screen.findByRole('button', { name: 'Sync Search Console now' }));

    expect(await screen.findByText('busy')).toBeInTheDocument();
    // the real state is shown, so the refusal note is gone
    expect(screen.getByText('no note')).toBeInTheDocument();
  });

  it('says how long to wait after a press refused for the cooldown', async () => {
    const synced = integrationFactory({ last_success_at: twoHoursAgo() });
    const cooling = {
      ...synced,
      refresh: { ...idle, cooldown_until: new Date(Date.now() + 5 * 60_000).toISOString() },
    };
    serve([synced], [cooling]);
    server.use(http.post(`${LIST}/:integrationId/sync`, ({ request }) => problem(request, 'sync_cooldown')));
    const { user } = renderWithProviders(probeAs('owner'));

    await user.click(await screen.findByRole('button', { name: 'Sync Search Console now' }));

    // the cache is read again and shows the cooldown: its wait reason replaces the refusal's note, once
    expect(await screen.findAllByText('Try again in a few minutes.')).toHaveLength(1);
  });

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
