'use client';

import { Swords } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { BrandRows, rankedBrands } from '../keyword-brands-cell';
import { InspectorSection } from '@/components/app/inspector/inspector-section';
import type { TrackedKeywordRow } from '@/lib/api/types';

/**
 * The brands that rank for this keyword on the device shown, best rank first with their rank, the own site among
 * them: the same data as the Brands column and the look of its list. The competitors set up in the project are not
 * listed here.
 */
export function CompetitorsSection({ row }: { row: TrackedKeywordRow }): ReactElement {
  const t = useTranslations('rankings.inspector.competitors');
  const columns = useTranslations('rankings.columns');
  const brands = rankedBrands(row, columns('brandsOwn'));
  return (
    <InspectorSection title={t('title')} icon={Swords} status="ready">
      {brands.length === 0 ? (
        <p className="type-body text-foreground-secondary">{t('none')}</p>
      ) : (
        <ol className="-mx-2 flex flex-col">
          <BrandRows brands={brands} />
        </ol>
      )}
    </InspectorSection>
  );
}
