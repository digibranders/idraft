'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { BarCard } from './bar-card';
import { countAndShare } from './share';
import type { TabContext } from '../tab-context';
import { EntitySwatch } from '@/components/app/entity/entity-swatch';
import { formatPercent } from '@/lib/format';
import { projectEntitiesQuery } from '@/lib/entities/project-entities';

/** The slots a competitor can take: `--chart-2` to `--chart-6`; `--chart-1` is your site's. */
const FIRST_COMPETITOR_SLOT = 2;

/** The brands the fan-out queries name: your site in `chart-1`, each competitor with its colour slot beside its name. */
export function BrandsCard({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('fanout.page.overview.brands');
  const entities = useQuery(projectEntitiesQuery(context.source));
  const { brands, queries_scanned: scanned } = context.overview;
  const slots = useMemo(
    () =>
      new Map(
        (entities.data?.data ?? []).map((entry) => [
          entry.entity.entity_id,
          entry.entity.color_index ?? entry.color_index,
        ]),
      ),
    [entities.data],
  );
  const rows = brands.map((brand) => {
    const own = brand.role === 'own';
    // Without a slot from the project, a competitor takes the next free one in the order read, never chart-1
    const slot = slots.get(brand.entity_id) ?? null;
    const index = brands.filter((other) => other.role !== 'own').indexOf(brand) + FIRST_COMPETITOR_SLOT;
    return {
      id: brand.entity_id,
      label: brand.name,
      own,
      icon: <EntitySwatch own={own} colorIndex={slot ?? (index <= 6 ? index : null)} />,
      value: {
        kind: 'value' as const,
        value: brand.queries,
        valueText: countAndShare(brand.queries, scanned),
        contextText: null,
      },
      accessibleText: t('row', {
        name: brand.name,
        count: brand.queries,
        total: scanned,
        share: formatPercent(scanned > 0 ? brand.queries / scanned : null, { decimals: 0 }),
      }),
    };
  });
  return (
    <BarCard
      title={t('title')}
      meta={t('meta', { count: scanned })}
      what={t('what')}
      how={t('how', { platform: context.platform })}
      caption={t('title')}
      labelHeader={t('label')}
      valueHeader={t('value')}
      rows={rows}
      emptyTitle={t('emptyTitle')}
      emptyReason={t('emptyReason')}
    />
  );
}
