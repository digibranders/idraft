import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PagesTabStrip } from './pages-tab-strip';
import { renderWithProviders } from '@/test/render';

describe('the Pages tab strip', () => {
  it('lists Overview, All pages and Monitoring as links, with the current one marked', () => {
    renderWithProviders(<PagesTabStrip workspaceSlug="acme" projectSlug="site" current="monitoring" />);
    const links = screen.getAllByRole('link');
    // The underline tab holds an unseen heavier copy of its label, so the names are read as assistive technology does
    for (const name of ['Overview', 'All pages', 'Monitoring'])
      expect(screen.getByRole('link', { name })).toBeInTheDocument();
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/acme/site/seo/pages',
      '/acme/site/seo/pages/all',
      '/acme/site/seo/pages/monitoring',
    ]);
    expect(screen.getByRole('link', { name: 'Monitoring' })).toHaveAttribute('aria-current', 'page');
  });
});
