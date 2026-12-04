/** The address the page is on in a test. No imports: a `vi.mock('next/navigation')` factory loads this module. */
export const nav = { search: '' };

export const navigationMock = (): object => ({
  useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined }),
  usePathname: () => '/digibranders/eventus-security/ai/fanout/queries',
  useSearchParams: () => new URLSearchParams(nav.search),
});
