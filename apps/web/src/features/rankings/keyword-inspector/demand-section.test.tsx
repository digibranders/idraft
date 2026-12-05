import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { VolumeByMonth } from './demand-section';
import type { KeywordDetail } from './inspector-queries';
import { renderWithProviders } from '@/test/render';

vi.mock('./inspector-queries', () => ({
  metricsHistoryQuery: () => ({
    queryKey: ['metrics-history-test'],
    queryFn: () =>
      Promise.resolve({ data: { snapshots: [], trend: { value: null }, seasonality: { is_seasonal: null } } }),
  }),
}));
vi.mock('@/components/app/chart/echart', () => ({ EChart: () => <div /> }));

const detailWith = (metrics: object | null): KeywordDetail =>
  ({ keyword: { keyword_id: 'k1' }, location_id: 2356, language_code: 'en', metrics }) as unknown as KeywordDetail;

describe('VolumeByMonth with no months', () => {
  it('says the volumes are on their way while Labs has not answered', async () => {
    renderWithProviders(<VolumeByMonth workspaceId="w1" detail={detailWith(null)} />);
    expect(await screen.findByRole('heading', { name: 'No monthly volumes yet' })).toBeInTheDocument();
    expect(await screen.findByText(/sends them with the keyword's first metrics/)).toBeInTheDocument();
  });

  it('says Labs has none for the keyword once Labs has answered without them', async () => {
    renderWithProviders(<VolumeByMonth workspaceId="w1" detail={detailWith({ search_volume: null })} />);
    expect(await screen.findByText(/has no monthly volumes for this keyword at this location/)).toBeInTheDocument();
    expect(screen.queryByText(/first metrics/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'No monthly volumes' })).toBeInTheDocument();
  });
});
