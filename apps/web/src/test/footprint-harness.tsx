import { footprintNav } from './footprint-nav';
import { SiteFootprintScreen, type SiteFootprintScreenProps } from '@/features/site-footprint/screen';
import type { Role } from '@/lib/api/types';
import { PermissionProvider } from '@/lib/permissions';
import { resetFootprintMock } from '@/mocks/handlers/site-footprint';
import { membershipFactory } from '@/mocks/factories/identity';
import { MOCK_PROJECTS, MOCK_WORKSPACE, mockUser } from '@/mocks/fixtures';
import { SESSION_COOKIE } from '@/mocks/session';
import { renderWithProviders, type ProvidedRenderOptions } from '@/test/render';

/** The harness of the Site footprint tests: the screen as the route composes it, signed in as a fixture role. */

const [fynix] = MOCK_PROJECTS;
if (fynix === undefined) throw new Error('The fixture projects are missing');

export const FOOTPRINT_PROPS: SiteFootprintScreenProps = {
  workspaceId: MOCK_WORKSPACE.workspace_id,
  workspaceSlug: 'digibranders',
  project: { id: fynix.project_id, slug: 'fynix', name: 'Fynix', timeZone: fynix.timezone },
  tab: 'overview',
};

export function signIn(role: Role = 'editor'): void {
  resetFootprintMock();
  document.cookie = `${SESSION_COOKIE}=mock.active.${mockUser(role).user_id}.${String(Date.now() + 600_000)}; Path=/; Secure`;
}

export function renderFootprint(
  role: Role = 'editor',
  options: ProvidedRenderOptions = {},
  props: Partial<SiteFootprintScreenProps> = {},
) {
  footprintNav.search = options.searchParams ?? '';
  return renderWithProviders(
    <PermissionProvider membership={membershipFactory(role)}>
      <SiteFootprintScreen {...FOOTPRINT_PROPS} {...props} />
    </PermissionProvider>,
    options,
  );
}
