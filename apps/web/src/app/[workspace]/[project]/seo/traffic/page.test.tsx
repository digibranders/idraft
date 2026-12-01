import { beforeEach, describe, expect, it, vi } from 'vitest';

import TrafficPage, { generateMetadata } from './page';
import { TrafficScreen } from '@/features/traffic';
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

const page = (project: string): Promise<unknown> =>
  TrafficPage({ params: Promise.resolve({ workspace: 'digibranders', project }), searchParams: Promise.resolve({}) });

beforeEach(() => {
  state.open = [fynix, cleanstart];
});

describe('Traffic of a project', () => {
  it('renders the screen with the project and its website', async () => {
    expect(await page('cleanstart')).toMatchObject({
      type: TrafficScreen,
      props: {
        workspaceId: 'w1',
        workspaceSlug: 'digibranders',
        project: {
          id: cleanstart.project_id,
          slug: 'cleanstart',
          name: cleanstart.name,
          timeZone: cleanstart.timezone,
          host: cleanstart.primary_domain?.host ?? null,
        },
      },
    });
  });

  it('is the 404 page for a project the member does not have', async () => {
    await expect(page('nobody')).rejects.toBeInstanceOf(missing.NotFound);
  });

  it('names the tab Traffic', async () => {
    await expect(generateMetadata()).resolves.toEqual({ title: 'traffic.title' });
  });
});
