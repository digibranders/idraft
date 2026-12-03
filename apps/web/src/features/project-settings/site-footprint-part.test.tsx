import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { SiteFootprintPart } from './site-footprint-part';
import type { Role } from '@/lib/api/types';
import { PermissionProvider } from '@/lib/permissions';
import { membershipFactory } from '@/mocks/factories/identity';
import { MOCK_PROJECTS, MOCK_WORKSPACE, mockUser } from '@/mocks/fixtures';
import { resetFootprintMock } from '@/mocks/handlers/site-footprint';
import { mswPath } from '@/mocks/respond';
import { SESSION_COOKIE } from '@/mocks/session';
import { axe } from '@/test/axe';
import { server } from '@/test/msw';
import { mockBrowser } from '@/test/mock-api';
import { renderWithProviders } from '@/test/render';

const [fynix] = MOCK_PROJECTS;
if (fynix === undefined) throw new Error('The fixture projects are missing');
const PROJECT_ID = fynix.project_id;
const SETTINGS = mswPath(
  `/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${fynix.project_id}/ai/site-footprint/settings`,
);

const SETTINGS_PATH = `/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${fynix.project_id}/ai/site-footprint/settings`;

function render(role: Role) {
  resetFootprintMock();
  document.cookie = `${SESSION_COOKIE}=mock.active.${mockUser(role).user_id}.${String(Date.now() + 600_000)}; Path=/; Secure`;
  return renderWithProviders(
    <PermissionProvider membership={membershipFactory(role)}>
      <SiteFootprintPart
        workspaceId={MOCK_WORKSPACE.workspace_id}
        workspaceSlug="digibranders"
        projectId={PROJECT_ID}
        projectSlug="fynix"
      />
    </PermissionProvider>,
  );
}

beforeEach(() => resetFootprintMock());

describe('the Site footprint part of the project settings', () => {
  it('shows the switch on, the monthly cap from the budget row and the amount spent', async () => {
    render('owner');
    expect(await screen.findByRole('switch', { name: 'Read the site footprint' })).toBeChecked();
    expect(screen.getByText('Monthly cap $25.00, $0.90 spent this month.')).toBeVisible();
  });

  it('writes the switch to the project the moment it flips', async () => {
    const { user } = render('owner');
    await user.click(await screen.findByRole('switch', { name: 'Read the site footprint' }));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Read the site footprint' })).not.toBeChecked());
    // The project holds it: another read of the setting, and the page itself, say the same
    const read = await mockBrowser('owner').call('GET', SETTINGS_PATH);
    expect(read.body).toMatchObject({ enabled: false });
    const page = await mockBrowser('owner').call('GET', SETTINGS_PATH.replace('/settings', ''));
    expect(page.body).toMatchObject({ state: 'disabled' });
  });

  it('shows a refused save and keeps the switch as it was saved', async () => {
    server.use(http.patch(SETTINGS, () => HttpResponse.json({ code: 'internal_error', status: 500 }, { status: 500 })));
    const { user } = render('owner');
    await user.click(await screen.findByRole('switch', { name: 'Read the site footprint' }));
    expect(await screen.findByText('The setting could not be saved. It is unchanged.')).toBeVisible();
    expect(screen.getByRole('switch', { name: 'Read the site footprint' })).toBeChecked();
  });

  it('links to Budgets for a person who manages budgets, and to nothing for one who does not', async () => {
    const { unmount } = render('owner');
    expect(await screen.findByRole('link', { name: 'Open Budgets' })).toHaveAttribute(
      'href',
      '/digibranders/fynix/settings/budgets',
    );
    unmount();
    render('viewer');
    await screen.findByRole('switch', { name: 'Read the site footprint' });
    expect(screen.queryByRole('link', { name: 'Open Budgets' })).not.toBeInTheDocument();
  });

  it('lets a member who may not change the project read the switch only', async () => {
    render('viewer');
    expect(await screen.findByRole('switch', { name: 'Read the site footprint' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('says a read is refused until a cap is set, when the budget row has none', async () => {
    server.use(http.get(SETTINGS, () => HttpResponse.json({ enabled: true, monthly_cap_usd: null, spent_usd: 0 })));
    render('owner');
    expect(await screen.findByText(/No monthly cap is set/)).toBeVisible();
  });

  it('passes axe', async () => {
    const { container } = render('owner');
    await screen.findByRole('switch', { name: 'Read the site footprint' });
    expect(await axe(container)).toHaveNoViolations();
  });
});
