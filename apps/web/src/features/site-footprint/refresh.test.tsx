import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { OnUrlUpdateFunction } from 'nuqs/adapters/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MOCK_PROJECTS, MOCK_WORKSPACE } from '@/mocks/fixtures';
import { mswPath, problem } from '@/mocks/respond';
import { money } from '@/mocks/site-footprint-wire';
import { mockBrowser } from '@/test/mock-api';
import { renderFootprint, signIn } from '@/test/footprint-harness';
import { server } from '@/test/msw';
import type { Schemas } from '@/lib/api/types';

vi.mock('next/navigation', async () => (await import('@/test/footprint-nav')).navigationMock);

const [fynix] = MOCK_PROJECTS;
const P = `/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${fynix?.project_id ?? ''}/ai/site-footprint`;
const ESTIMATE = mswPath(`${P}/refresh-estimate`);
const REFRESH = mswPath(`${P}/refresh`);

/** The estimate route's answer for the own site, as the API words it: amounts are decimal strings. */
const estimateBody = (estimate: string, headroom: string | null): Schemas['FootprintRefreshEstimate'] => ({
  brand: { domain: 'eventussecurity.com', kind: 'own' },
  estimate_usd: estimate,
  headroom_usd: headroom,
  blocked: null,
});

/** Answers every refresh and keeps what was sent, so a test can read the body the dialog confirmed. */
function recordRefresh(): { bodies: unknown[] } {
  const seen: { bodies: unknown[] } = { bodies: [] };
  server.use(
    http.post(REFRESH, async ({ request }) => {
      seen.bodies.push(await request.json());
      return HttpResponse.json({ state: 'queued' }, { status: 202 });
    }),
  );
  return seen;
}

beforeEach(() => signIn('editor'));

describe('the paid read controls', () => {
  it('confirms a refresh of the own site: the amount and the budget left, then the request carries them', async () => {
    const seen = recordRefresh();
    const { user } = renderFootprint('editor');
    await user.click(await screen.findByRole('button', { name: 'Refresh now' }));
    const dialog = await screen.findByRole('dialog', { name: 'Refresh your site' });
    expect(await within(dialog).findByText('Costs up to $1.90')).toBeVisible();
    expect(within(dialog).getByText("$24.10 left of this month's budget")).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Confirm $1.90' }));
    await waitFor(() => expect(seen.bodies).toEqual([{ brand: 'eventussecurity.com', confirm_estimate_usd: 1.9 }]));
    expect(await screen.findByText('Read queued for your site')).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /^Refresh / })).not.toBeInTheDocument());
  });

  it('confirms the read of an added brand with that brand', async () => {
    const seen = recordRefresh();
    const { user } = renderFootprint('editor', { searchParams: 'brand=cleanstart.com' });
    await user.click(await screen.findByRole('button', { name: 'Refresh now' }));
    const dialog = await screen.findByRole('dialog', { name: 'Refresh cleanstart.com' });
    await user.click(await within(dialog).findByRole('button', { name: 'Confirm $1.90' }));
    await waitFor(() => expect(seen.bodies).toEqual([{ brand: 'cleanstart.com', confirm_estimate_usd: 1.9 }]));
  });

  it('offers "Read now" on a brand with no read, and sends that brand', async () => {
    const seen = recordRefresh();
    const { user } = renderFootprint('editor', { searchParams: 'brand=cybernx.com' });
    await user.click(await screen.findByRole('button', { name: 'Read now' }));
    const dialog = await screen.findByRole('dialog', { name: 'Read cybernx.com' });
    await user.click(await within(dialog).findByRole('button', { name: 'Confirm $1.90' }));
    await waitFor(() => expect(seen.bodies).toEqual([{ brand: 'cybernx.com', confirm_estimate_usd: 1.9 }]));
  });

  it('re-opens the dialog with the new amount on a 409 and sends the new amount on the next confirm', async () => {
    let estimate = 1.5;
    const sent: unknown[] = [];
    server.use(
      http.get(ESTIMATE, () => HttpResponse.json(estimateBody(money(estimate), '24.10'))),
      http.post(REFRESH, async ({ request }) => {
        const body = await request.json();
        sent.push(body);
        if (estimate === 1.5) {
          // The price moved after the dialog read it
          estimate = 1.9;
          return problem(request, 'estimate_changed', { estimate_usd: '1.90' });
        }
        return HttpResponse.json({ state: 'queued' }, { status: 202 });
      }),
    );
    const { user } = renderFootprint('editor');
    await user.click(await screen.findByRole('button', { name: 'Refresh now' }));
    const dialog = await screen.findByRole('dialog', { name: /^(Refresh|Read) / });
    await user.click(await within(dialog).findByRole('button', { name: 'Confirm $1.50' }));
    expect(await within(dialog).findByText('The estimate changed to $1.90. Check it and confirm again.')).toBeVisible();
    await user.click(await within(dialog).findByRole('button', { name: 'Confirm $1.90' }));
    await waitFor(() =>
      expect(sent).toEqual([
        { brand: 'eventussecurity.com', confirm_estimate_usd: 1.5 },
        { brand: 'eventussecurity.com', confirm_estimate_usd: 1.9 },
      ]),
    );
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /^Refresh / })).not.toBeInTheDocument());
  });

  it('hides the buttons from a role without runs:trigger', async () => {
    renderFootprint('viewer');
    await screen.findByRole('navigation', { name: 'Site footprint views' });
    await screen.findAllByLabelText(/^Answers citing you/);
    expect(screen.queryByRole('button', { name: 'Refresh now' })).not.toBeInTheDocument();
  });

  it('hides "Read now" from a role without runs:trigger', async () => {
    renderFootprint('viewer', { searchParams: 'brand=cybernx.com' });
    expect(await screen.findByText('cybernx.com has not been read yet')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Read now' })).not.toBeInTheDocument();
  });

  it('says a read is under way once one is confirmed for a brand with no read', async () => {
    const { user } = renderFootprint('editor', { searchParams: 'brand=cybernx.com' });
    await user.click(await screen.findByRole('button', { name: 'Read now' }));
    const dialog = await screen.findByRole('dialog', { name: 'Read cybernx.com' });
    await user.click(await within(dialog).findByRole('button', { name: 'Confirm $1.90' }));
    expect(await screen.findByText('A read is under way')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Read now' })).not.toBeInTheDocument();
  });

  it('does not let a read be confirmed that costs more than the budget has left, and says so', async () => {
    server.use(http.get(ESTIMATE, () => HttpResponse.json(estimateBody('3.00', '1.00'))));
    const { user } = renderFootprint('owner');
    signIn('owner');
    await user.click(await screen.findByRole('button', { name: 'Refresh now' }));
    const dialog = await screen.findByRole('dialog', { name: /^(Refresh|Read) / });
    expect(await within(dialog).findByText(/budget has \$1\.00 left/)).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Confirm $3.00' })).toBeDisabled();
    expect(within(dialog).getByRole('link', { name: 'Open Budgets' })).toHaveAttribute(
      'href',
      '/digibranders/fynix/settings/budgets',
    );
  });

  it('shows the last read with its time, how it started, cost and the rows stored against the totals', async () => {
    renderFootprint('viewer');
    expect(
      await screen.findByText(
        /^Last read Dec 2, \d\d:\d\d, monthly read, \$1\.18, Google AI Overview: 82 of 82 answers stored; ChatGPT: 12 of 12 answers stored$/,
      ),
    ).toBeVisible();
  });

  it('removes an added brand with no read and goes back to the own site', async () => {
    await mockBrowser('owner').call('POST', `${P}/brands`, { domain: 'newsite.io' });
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { user } = renderFootprint('owner', { onUrlUpdate, searchParams: 'brand=newsite.io' });
    expect(await screen.findByText('newsite.io has not been read yet')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Remove brand' }));
    expect(await screen.findByText('newsite.io removed')).toBeVisible();
    await waitFor(() => expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString ?? '').not.toContain('brand='));
  });

  it('offers only the way back for a competitor with no read', async () => {
    renderFootprint('owner', { searchParams: 'brand=cybernx.com' });
    expect(await screen.findByRole('button', { name: 'Back to your site' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Remove brand' })).not.toBeInTheDocument();
  });
});
