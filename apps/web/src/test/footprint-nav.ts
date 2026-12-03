import { vi } from 'vitest';

/**
 * The `next/navigation` mock of the screen tests. It lives apart from `test-kit.tsx`, which imports the screen: a mock
 * factory that loads a module importing the mocked module would wait for itself.
 */

/** The address the page is on, which the tabs carry over. */
export const footprintNav = { search: '' };

export const navigationMock = {
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/digibranders/fynix/ai/site-footprint',
  useSearchParams: () => new URLSearchParams(footprintNav.search),
};
