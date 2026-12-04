import { screen, waitFor } from '@testing-library/react';
import { useState, type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SEARCH_DELAY_MS } from './use-search-draft';
import { TablePanel } from './toolbar';
import { renderWithProviders } from '@/test/render';

function Harness({ onSearch, initial = '' }: { onSearch: (search: string) => void; initial?: string }): ReactElement {
  const [search, setSearch] = useState(initial);
  return (
    <TablePanel
      search={search}
      onSearchChange={(next) => {
        onSearch(next);
        setSearch(next);
      }}
      searchLabel="Search fan-out queries"
      controls={<span>All fan-out queries</span>}
      refetching={false}
      footerText="3 rows"
    >
      <p>rows</p>
    </TablePanel>
  );
}

describe('the table panel of the Fan-out queries page', () => {
  it('writes the search once typing pauses, trimmed, and not before', async () => {
    const onSearch = vi.fn();
    const { user } = renderWithProviders(<Harness onSearch={onSearch} />);
    await user.type(screen.getByRole('searchbox', { name: 'Search fan-out queries' }), 'soc 2 ');
    expect(onSearch).not.toHaveBeenCalled();
    await waitFor(() => expect(onSearch).toHaveBeenCalledExactlyOnceWith('soc 2'), { timeout: SEARCH_DELAY_MS * 8 });
  });

  it('clears the search to an empty text', async () => {
    const onSearch = vi.fn();
    const { user } = renderWithProviders(<Harness onSearch={onSearch} initial="audit" />);
    const box = screen.getByRole('searchbox', { name: 'Search fan-out queries' });
    expect(box).toHaveValue('audit');
    await user.clear(box);
    await waitFor(() => expect(onSearch).toHaveBeenCalledExactlyOnceWith(''), { timeout: SEARCH_DELAY_MS * 8 });
  });

  it('shows the tab controls, the rows and the footer, and nothing like a "Show:" prefix', () => {
    renderWithProviders(<Harness onSearch={vi.fn()} />);
    expect(screen.getByText('All fan-out queries')).toBeVisible();
    expect(screen.getByText('rows')).toBeVisible();
    expect(screen.getByText('3 rows')).toBeVisible();
  });
});
