import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FanoutScreen, type FanoutScreenProps } from '../screen';
import type { Role, Schemas } from '@/lib/api/types';
import { setAiSeeded } from '@/mocks/ai-seed';
import { PermissionProvider } from '@/lib/permissions';
import { membershipFactory } from '@/mocks/factories/identity';
import { MOCK_PROJECTS, MOCK_WORKSPACE, mockUser } from '@/mocks/fixtures';
import { mswPath, problem } from '@/mocks/respond';
import { SESSION_COOKIE } from '@/mocks/session';
import { axe } from '@/test/axe';
import { server } from '@/test/msw';
import { renderWithProviders } from '@/test/render';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/digibranders/eventus-security/ai/fanout',
  useSearchParams: () => new URLSearchParams(''),
}));

const eventus = MOCK_PROJECTS.find((project) => project.slug === 'eventus-security');
const fynix = MOCK_PROJECTS.find((project) => project.slug === 'fynix');
if (eventus === undefined || fynix === undefined) throw new Error('The Eventus and Fynix fixture projects are missing');
const BASE = `/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${eventus.project_id}/ai`;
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
  tab: 'overview',
};

function render(props: Partial<FanoutScreenProps> = {}, role: Role = 'editor') {
  document.cookie = `${SESSION_COOKIE}=mock.active.${mockUser(role).user_id}.${String(Date.now() + 600_000)}; Path=/; Secure`;
  return renderWithProviders(
    <PermissionProvider membership={membershipFactory(role)}>
      <FanoutScreen {...PROPS} {...props} />
    </PermissionProvider>,
  );
}

const TITLES = [
  'Answers that ran a search',
  'Fan-out queries per answer',
  'Your site in these searches',
  'Brands the fan-out queries mention',
  'What ChatGPT adds to your prompts',
  'Where the searches land',
  'By platform',
] as const;

/** The card with this title: the frame (a section) around its heading. */
async function card(title: string): Promise<HTMLElement> {
  const frame = (await screen.findByRole('heading', { name: title })).closest('section');
  if (frame === null) throw new Error(`No card around ${title}`);
  return frame;
}

beforeEach(() => setAiSeeded(true));
afterEach(() => setAiSeeded(false));

describe('the Overview tab', () => {
  it('draws the seven cards in order, each with a value of the Eventus world', async () => {
    render();
    await card(TITLES[6]);
    const region = screen.getByRole('region', { name: 'Overview cards' });
    expect(
      within(region)
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(TITLES);
    // Buckets, the funnel and the platform table are text; the trend is a canvas with a text alternative
    const perAnswer = await card(TITLES[1]);
    expect(within(perAnswer).getByRole('list', { name: 'Fan-out queries per answer' })).toBeVisible();
    expect(within(perAnswer).getByText('5 or more')).toBeVisible();
    const funnel = await card(TITLES[2]);
    expect(within(funnel).getByText('Your site retrieved')).toBeVisible();
    expect(within(funnel).getByText('Your site cited')).toBeVisible();
    expect(within(await card(TITLES[3])).getByText('Eventus Security')).toBeVisible();
    expect(within(await card(TITLES[4])).getAllByText(/^“.+”$/).length).toBeGreaterThan(0);
    expect(await within(await card(TITLES[5])).findByRole('table')).toBeVisible();
    expect(within(await card(TITLES[6])).getByText('ChatGPT')).toBeVisible();
  });

  it('says a platform that does not show its searches does not show them, not 0', async () => {
    render();
    const platforms = await card(TITLES[6]);
    expect((await within(platforms).findAllByText('Does not show its searches')).length).toBeGreaterThanOrEqual(2);
    expect(within(platforms).queryByText('0')).not.toBeInTheDocument();
  });

  it('shows each card its empty state, and no 0%, for a project with no answer', async () => {
    render({ project: { ...PROPS.project, id: fynix.project_id, slug: 'fynix', timeZone: fynix.timezone } });
    for (const title of [TITLES[0], TITLES[1], TITLES[2], TITLES[3], TITLES[4], TITLES[6]]) {
      const frame = await card(title);
      expect(within(frame).queryByText(/0%/)).not.toBeInTheDocument();
    }
    expect(await screen.findByText('No answer ran a search')).toBeVisible();
    expect(await screen.findByText('No brand mentioned')).toBeVisible();
  });

  it('says where the wording comes from when more fan-out queries were issued than were read', async () => {
    const overview: Schemas['FanoutOverview'] = {
      meta: {
        answers: 10,
        answers_truncated: 0,
        answers_with_fanout: 8,
        engine_codes: ['chatgpt_web'],
        engines_without_fanout: [],
        include_branded: false,
        min_support: 1,
        window: { from: '2026-11-01', to: '2026-11-28', timezone: 'UTC' },
      },
      totals: {
        answers: 10,
        answers_with_fanout: 8,
        answers_with_retrieval: 8,
        answers_not_stored: 0,
        answers_truncated: 0,
        distinct_queries: 52,
        fanout_mean: 2,
        fanout_max: 4,
        own_retrieved: 2,
        own_cited: 1,
      },
      weeks: [{ week_start: '2026-11-02', answers: 10, answers_with_fanout: 8 }],
      histogram: [
        { bucket: '0', answers: 2 },
        { bucket: '1', answers: 2 },
        { bucket: '2', answers: 2 },
        { bucket: '3', answers: 2 },
        { bucket: '4', answers: 2 },
        { bucket: '5+', answers: 0 },
      ],
      engines: [
        { engine_code: 'chatgpt_web', exposes_fanout: true, answers: 10, answers_with_fanout: 8, fanout_mean: 2 },
      ],
      queries_scanned: 12,
      added_words: [{ word: 'best', queries: 5, observations: 6 }],
      brands: [],
    };
    server.use(http.get(mswPath(`${BASE}/fanout-overview`), () => HttpResponse.json(overview)));
    render();
    expect(await screen.findByText('from the 12 most issued fan-out queries')).toBeVisible();
    expect(screen.getByText('\u201cbest\u201d')).toBeVisible();
  });

  it('shows the error of the retrieved domains in its card only, with a retry', async () => {
    server.use(http.get(mswPath(`${BASE}/retrieval-results`), ({ request }) => problem(request, 'internal_error')));
    render();
    const frame = await card(TITLES[5]);
    expect(await within(frame).findByText('Could not load the retrieved domains')).toBeVisible();
    expect(within(frame).getByRole('button', { name: 'Try again' })).toBeVisible();
    expect(await card(TITLES[0])).toBeVisible();
  });

  it('passes axe', async () => {
    const { container } = render();
    await card(TITLES[6]);
    expect(await axe(container)).toHaveNoViolations();
  });
});
