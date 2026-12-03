import { beforeEach, describe, expect, it, vi } from 'vitest';

import OverviewPage, { generateMetadata } from './page';
import CompetitionPage from './competition/page';
import FirstPartyPage from './first-party/page';
import PagesPage from './pages/page';
import PromptsPage from './prompts/page';
import { SiteFootprintScreen } from '@/features/site-footprint';
import type { components } from '@/lib/api/schema';
import { projectFactory } from '@/mocks/factories/project';
import { MOCK_PROJECTS } from '@/mocks/fixtures';

type Project = components['schemas']['Project'];

/** What `notFound()` throws in the app: here a plain error. */
const missing = vi.hoisted(() => {
  class NotFound extends Error {}
  return { NotFound };
});
const state = vi.hoisted((): { open: Project[] } => ({ open: [] }));

vi.mock('next/navigation', () => ({
  notFound: (): never => {
    throw new missing.NotFound('not found');
  },
}));
vi.mock('next-intl/server', () => ({
  getTranslations: (namespace: string) => Promise.resolve((key: string) => `${namespace}.${key}`),
}));
vi.mock('@/lib/session/server', () => ({
  requireMembership: () =>
    Promise.resolve({
      membership: { workspace: { slug: 'digibranders', name: 'Digibranders', workspace_id: 'w1' } },
    }),
}));
vi.mock('@/lib/projects/server', () => ({ projectsOfMembership: () => Promise.resolve(state.open) }));

const [fynixSeed, cleanstartSeed] = MOCK_PROJECTS;
if (fynixSeed === undefined || cleanstartSeed === undefined) throw new Error('The fixture projects are missing');
const fynix = projectFactory(fynixSeed);
const cleanstart = projectFactory(cleanstartSeed);

type Page = (props: { params: Promise<{ workspace: string; project: string }> }) => Promise<unknown>;
const PAGES: readonly (readonly [string, Page])[] = [
  ['overview', OverviewPage as Page],
  ['pages', PagesPage as Page],
  ['prompts', PromptsPage as Page],
  ['competition', CompetitionPage as Page],
  ['first-party', FirstPartyPage as Page],
];
const params = (project: string): { params: Promise<{ workspace: string; project: string }> } => ({
  params: Promise.resolve({ workspace: 'digibranders', project }),
});

beforeEach(() => {
  state.open = [fynix, cleanstart];
});

describe('Site footprint of a project', () => {
  it.each(PAGES)('renders the screen for the %s tab, for a project the member can open', async (tab, page) => {
    expect(await page(params('cleanstart'))).toMatchObject({
      type: SiteFootprintScreen,
      props: {
        workspaceId: 'w1',
        workspaceSlug: 'digibranders',
        project: {
          id: cleanstart.project_id,
          slug: 'cleanstart',
          name: 'Cleanstart',
          timeZone: cleanstart.timezone,
        },
        tab,
      },
    });
  });

  it.each(PAGES)('answers not found on the %s tab for a project the member cannot open', async (_tab, page) => {
    state.open = [fynix];
    await expect(page(params('cleanstart'))).rejects.toBeInstanceOf(missing.NotFound);
  });

  it('titles the page from the messages', async () => {
    expect(await generateMetadata()).toEqual({ title: 'siteFootprint.title' });
  });
});
