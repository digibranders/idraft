import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CompetitorsSection } from './competitors-section';
import type { TrackedKeywordRow } from '@/lib/api/types';
import { renderWithProviders } from '@/test/render';

const rival = (id: string, name: string, state: 'ranked' | 'beyond_depth', rank: number | null, color: number) => ({
  entity: { entity_id: id, canonical_name: name, color_index: color },
  current: { state, rank },
});

const keyword = (
  rivals: ReturnType<typeof rival>[],
  own: { state: 'ranked' | 'beyond_depth'; rank: number | null },
): TrackedKeywordRow => ({ competitor_ranks: rivals, state: { current: own } }) as unknown as TrackedKeywordRow;

describe('CompetitorsSection', () => {
  it('lists the brands that rank, best rank first, with the own site marked You', () => {
    renderWithProviders(
      <CompetitorsSection
        row={keyword([rival('a', 'Argus Ops', 'ranked', 24, 3), rival('b', 'Blueshield', 'ranked', 7, 2)], {
          state: 'ranked',
          rank: 11,
        })}
      />,
    );

    const rows = within(
      screen.getByRole('heading', { name: 'Competitors' }).closest('section') as HTMLElement,
    ).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual(['1Blueshield7', '2Your siteYou11', '3Argus Ops24']);
  });

  it('leaves out a competitor that does not rank, and has no explanation line or Edit button', () => {
    renderWithProviders(
      <CompetitorsSection
        row={keyword([rival('a', 'Argus Ops', 'beyond_depth', null, 3), rival('b', 'Blueshield', 'ranked', 7, 2)], {
          state: 'beyond_depth',
          rank: null,
        })}
      />,
    );

    expect(screen.queryByText('Argus Ops')).toBeNull();
    expect(screen.getByText('Blueshield')).toBeInTheDocument();
    expect(screen.queryByText(/Rank checks compare/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Edit/ })).toBeNull();
  });

  it('says so when no brand ranks', () => {
    renderWithProviders(<CompetitorsSection row={keyword([], { state: 'beyond_depth', rank: null })} />);

    expect(screen.getByText('No brand ranks for this keyword yet')).toBeInTheDocument();
  });
});
