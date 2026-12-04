import { screen, waitFor, within } from '@testing-library/react';
import type { OnUrlUpdateFunction } from 'nuqs/adapters/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { nav } from '../queries/nav-mock';
import { FanoutScreen, type FanoutScreenProps } from '../screen';
import { PermissionProvider } from '@/lib/permissions';
import { membershipFactory } from '@/mocks/factories/identity';
import { MOCK_PROJECTS, MOCK_WORKSPACE, mockUser } from '@/mocks/fixtures';
import { SESSION_COOKIE } from '@/mocks/session';
import { renderWithProviders, type ProvidedRenderOptions } from '@/test/render';
import { setAiSeeded } from '@/mocks/ai-seed';
import { axe } from '@/test/axe';

vi.mock('next/navigation', async () => (await import('../queries/nav-mock')).navigationMock());

const eventus = MOCK_PROJECTS.find((project) => project.slug === 'eventus-security');
if (eventus === undefined) throw new Error('The Eventus fixture project is missing');
const PROPS: FanoutScreenProps = {
  workspaceId: MOCK_WORKSPACE.workspace_id,
  workspaceSlug: 'digibranders',
  project: {
    id: eventus.project_id,
    slug: 'eventus-security',
    name: 'Eventus Security',
    timeZone: eventus.timezone,
    ownDomain: eventus.host,
  },
  tab: 'queries',
};

function renderQueries(options: ProvidedRenderOptions = {}): ReturnType<typeof renderWithProviders> {
  nav.search = options.searchParams ?? '';
  document.cookie = `${SESSION_COOKIE}=mock.active.${mockUser('editor').user_id}.${String(Date.now() + 600_000)}; Path=/; Secure`;
  return renderWithProviders(
    <PermissionProvider membership={membershipFactory('editor')}>
      <FanoutScreen {...PROPS} />
    </PermissionProvider>,
    options,
  );
}

beforeEach(() => {
  nav.search = '';
  setAiSeeded(true);
});
afterEach(() => setAiSeeded(false));

describe('the fan-out query drawer', () => {
  it('opens from a row, writes inspect to the address and shows the six sections', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { user } = renderQueries({ onUrlUpdate });
    const table = await screen.findByRole('table', { name: 'Fan-out queries' });
    await user.click(within(table).getAllByRole('button', { name: /^Open / })[0] as HTMLElement);
    await waitFor(() => expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toContain('inspect=fanout-query'));
    for (const title of [
      'This fan-out query',
      'Answers by week',
      'Your site in these answers',
      'Prompts whose answers issued it',
      'Issued in the same answers',
      'Retrieved in the same answers',
    ]) {
      expect(await screen.findByRole('heading', { name: title })).toBeVisible();
    }
    expect(screen.getByText('ChatGPT does not say which search found which page.')).toBeVisible();
  });

  it('opens the prompt drawer from a prompt of the list', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { user } = renderQueries({ onUrlUpdate });
    const table = await screen.findByRole('table', { name: 'Fan-out queries' });
    await user.click(within(table).getAllByRole('button', { name: /^Open / })[0] as HTMLElement);
    await user.click((await screen.findAllByRole('button', { name: /^Open the prompt / }))[0] as HTMLElement);
    await waitFor(() => expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toContain('inspect=fanout-prompt'));
  });

  it('says the fan-out query is not in this period when the detail is a 404', async () => {
    renderQueries({ searchParams: 'inspect=fanout-query%3Achatgpt_web%3Anobody%2520issued%2520this' });
    expect(await screen.findByText('This fan-out query is not in this period')).toBeVisible();
  });

  it('passes axe', async () => {
    const { user, baseElement } = renderQueries();
    const table = await screen.findByRole('table', { name: 'Fan-out queries' });
    await user.click(within(table).getAllByRole('button', { name: /^Open / })[0] as HTMLElement);
    await screen.findByRole('heading', { name: 'Retrieved in the same answers' });
    expect(await axe(baseElement)).toHaveNoViolations();
  });
});
