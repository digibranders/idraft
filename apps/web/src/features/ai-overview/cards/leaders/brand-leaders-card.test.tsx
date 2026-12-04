import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { useEffect, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import TopMentionedBrandsCard from './top-mentioned-brands-card';
import TopRecommendedBrandsCard from './top-recommended-brands-card';
import { CardInfoProvider } from '@/components/app/chart/card-info';
import { ExportProvider, useExportBlocks, type ExportRead } from '../../export/export-registry';
import type { CardProps } from '@/features/layouts';
import type { BrandLeader, BrandLeadersResponse } from '@/lib/api/types';
import { clearPreferences } from '@/lib/preferences/storage';
import { axe } from '@/test/axe';
import { cardInOverview } from '@/test/ai-overview-harness';
import { stubViewport } from '@/test/customize-harness';
import { server } from '@/test/msw';
import { failing, renderWithoutPlatform } from '@/test/overview-no-platform';
import { renderWithProviders } from '@/test/render';

vi.mock('next/navigation', async () => (await import('@/test/next-navigation')).navigationModule);

const LEADERS = '*/api/v1/workspaces/:w/projects/:p/ai/brands/leaders';
const MENTIONED = 'Brands mentioned in the answers, most first';
const RECOMMENDED = 'Brands recommended in the answers, most first';

beforeEach(() => {
  vi.setSystemTime(new Date('2026-11-12T12:00:00Z'));
  stubViewport();
});
afterEach(() => {
  clearPreferences();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const brand = (rank: number, name: string, count: number, kind: BrandLeader['kind'] = 'other'): BrandLeader => ({
  key: `brand:${name}`,
  name,
  kind,
  entity_id: null,
  count,
  share: count / 200,
  rank,
});

/** Ten brands named in 200 brand mentions; you are the fourteenth of 20. */
function response(measure: 'mentions' | 'recommendations' = 'mentions'): BrandLeadersResponse {
  const data = Array.from({ length: 10 }, (_, index) => brand(index + 1, `Brand ${String(index + 1)}`, 30 - index));
  return {
    data,
    meta: {
      measure,
      total: 200,
      ranked: 20,
      own: { ...brand(14, 'Fynix', 4, 'own'), key: 'entity:own' },
      coverage: { answers: 100, read: 60 },
    },
  };
}

const sink: { read: () => ExportRead } = { read: () => ({ blocks: [], loading: 0 }) };
function Reader(): ReactElement {
  const reader = useExportBlocks();
  useEffect(() => {
    sink.read = reader;
  }, [reader]);
  return <></>;
}

function renderCard(Brands: (props: CardProps) => ReactElement, type: string): ReturnType<typeof renderWithProviders> {
  const Card = (props: CardProps): ReactElement => (
    <ExportProvider>
      <Reader />
      <CardInfoProvider>
        <Brands {...props} />
      </CardInfoProvider>
    </ExportProvider>
  );
  return renderWithProviders(cardInOverview({ type, Card, world: 'fynix', role: 'admin' }), {
    searchParams: 'cmp=off',
  });
}

const serve = (body: BrandLeadersResponse = response()): void => {
  server.use(http.get(LEADERS, () => HttpResponse.json(body)));
};

describe('the top mentioned brands card', () => {
  it('lists ten brands and adds you under them with your place when you are outside the ten', async () => {
    serve();
    renderCard(TopMentionedBrandsCard, 'ai.top_mentioned_brands');
    const items = within(await screen.findByRole('list', { name: MENTIONED })).getAllByRole('listitem');
    expect(items).toHaveLength(11);
    expect(within(items[0] as HTMLElement).getByText('Brand 1')).toBeInTheDocument();
    expect(within(items[0] as HTMLElement).getByText('15%')).toBeInTheDocument();
    const own = items[10] as HTMLElement;
    expect(within(own).getByText('Fynix (you)')).toBeInTheDocument();
    expect(within(own).getByText('place 14')).toBeInTheDocument();
    const bar = (item: HTMLElement): string =>
      item.querySelector<HTMLElement>('[data-slot="leader-bar"]')?.style.getPropertyValue('--bar-color') ?? '';
    expect(bar(own)).toBe('var(--chart-1)');
    expect(bar(items[0] as HTMLElement)).toBe('var(--chart-bar-neutral)');
  });

  it('asks for the mentions, ten of them', async () => {
    const asked = vi.fn<(url: URL) => void>();
    server.use(
      http.get(LEADERS, ({ request }) => {
        asked(new URL(request.url));
        return HttpResponse.json(response());
      }),
    );
    renderCard(TopMentionedBrandsCard, 'ai.top_mentioned_brands');
    await screen.findByRole('list', { name: MENTIONED });
    const url = asked.mock.calls[0]?.[0];
    expect(url?.searchParams.get('measure')).toBe('mentions');
    expect(url?.searchParams.get('limit')).toBe('10');
  });

  it('says how many answers were read for brands you do not track, and how many brands are not shown', async () => {
    serve();
    renderCard(TopMentionedBrandsCard, 'ai.top_mentioned_brands');
    await screen.findByRole('list', { name: MENTIONED });
    expect(screen.getByText(/counted on 60 of 100 answers/i)).toBeInTheDocument();
    expect(screen.getByText('9 more brands are not shown.')).toBeInTheDocument();
  });

  it('registers the rows for the export with the place and the kind', async () => {
    serve();
    renderCard(TopMentionedBrandsCard, 'ai.top_mentioned_brands');
    await screen.findByRole('list', { name: MENTIONED });
    const block = sink.read().blocks[0];
    expect(block?.header).toEqual(expect.arrayContaining(['Place', 'Kind']));
    expect(block?.rows).toHaveLength(11);
  });

  it('passes axe', async () => {
    serve();
    const { container } = renderCard(TopMentionedBrandsCard, 'ai.top_mentioned_brands');
    await screen.findByRole('list', { name: MENTIONED });
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows the idle state, and asks nothing, when no platform is on for the project', async () => {
    const asked = vi.fn();
    server.use(
      http.get(LEADERS, () => {
        asked();
        return HttpResponse.json(response());
      }),
    );
    renderWithoutPlatform(
      <TopMentionedBrandsCard
        item={{ id: 'bare', type: 'ai.top_mentioned_brands' }}
        options={{}}
        width="third"
        mode="view"
        live
      />,
    );
    expect(await screen.findByText('Not available for this scope')).toBeInTheDocument();
    expect(asked).not.toHaveBeenCalled();
  });

  it('shows Retry and an error id for a failed read', async () => {
    server.use(http.get(LEADERS, () => failing('req-9')));
    renderCard(TopMentionedBrandsCard, 'ai.top_mentioned_brands');
    expect(await screen.findByText('Could not load top mentioned brands')).toBeInTheDocument();
    expect(screen.getByText('Error ID req-9')).toBeInTheDocument();
  });
});

describe('the top recommended brands card', () => {
  it('asks for the recommendations and lists the brands that are recommended', async () => {
    const asked = vi.fn<(url: URL) => void>();
    server.use(
      http.get(LEADERS, ({ request }) => {
        asked(new URL(request.url));
        return HttpResponse.json(response('recommendations'));
      }),
    );
    renderCard(TopRecommendedBrandsCard, 'ai.top_recommended_brands');
    const items = within(await screen.findByRole('list', { name: RECOMMENDED })).getAllByRole('listitem');
    expect(items).toHaveLength(11);
    expect(asked.mock.calls[0]?.[0].searchParams.get('measure')).toBe('recommendations');
    expect(screen.getByRole('heading', { name: 'Top recommended brands' })).toBeInTheDocument();
  });

  it('says no brand is recommended when no answer recommends one', async () => {
    serve({
      data: [],
      meta: {
        measure: 'recommendations',
        total: 0,
        ranked: 0,
        own: { ...brand(1, 'Fynix', 0, 'own'), key: 'entity:own', share: 0 },
        coverage: { answers: 100, read: 100 },
      },
    });
    renderCard(TopRecommendedBrandsCard, 'ai.top_recommended_brands');
    expect(await screen.findByRole('heading', { name: 'Top recommended brands' })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: RECOMMENDED })).not.toBeInTheDocument();
  });
});
