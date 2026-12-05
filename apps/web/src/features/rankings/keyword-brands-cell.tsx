'use client';

import { useTranslations } from 'next-intl';
import { useState, type ReactElement } from 'react';

import { ListPopover, ListRow } from '@/components/app/list-popover/list-popover';
import { MarkedList, PresenceMark } from '@/components/app/list-popover/presence-mark';
import { EntitySwatch } from '@/components/app/entity/entity-swatch';
import { Badge } from '@/components/ui/badge';
import type { TrackedKeywordRow } from '@/lib/api/types';
import { formatInteger } from '@/lib/format';

/** How many names the cell shows before "+N". */
const NAMES_SHOWN = 3;

export interface RankedBrand {
  id: string;
  name: string;
  colorIndex: number | null;
  own: boolean;
  rank: number;
}

/** The brands that rank for the keyword on this device, the own site among them, best rank first; `[]` when none does. */
export function rankedBrands(row: TrackedKeywordRow, ownName: string): RankedBrand[] {
  const rivals = (row.competitor_ranks ?? []).flatMap((entry): RankedBrand[] =>
    entry.current.state === 'ranked' && entry.current.rank !== null
      ? [
          {
            id: entry.entity.entity_id,
            name: entry.entity.canonical_name,
            colorIndex: entry.entity.color_index,
            own: false,
            rank: entry.current.rank,
          },
        ]
      : [],
  );
  const own = row.state.current;
  const mine: RankedBrand[] =
    own.state === 'ranked' && own.rank !== null
      ? [{ id: 'own', name: ownName, colorIndex: null, own: true, rank: own.rank }]
      : [];
  return [...rivals, ...mine].sort((a, b) => a.rank - b.rank);
}

/**
 * The Brands cell, in the shape of the Prompts column: a green check or a grey dash for the own site, the first three
 * competitors that rank for the keyword with "+N", and a list of every brand with its rank.
 */
export function KeywordBrandsCell({ row }: { row: TrackedKeywordRow }): ReactElement | null {
  const t = useTranslations('rankings.columns');
  const [open, setOpen] = useState(false);
  const brands = rankedBrands(row, t('brandsOwn'));
  const rivals = brands.filter((brand) => !brand.own);
  if (rivals.length === 0) return null;
  const ownRanked = brands.some((brand) => brand.own);

  return (
    <MarkedList mark={<PresenceMark present={ownRanked} yes={t('brandsOwnRanks')} no={t('brandsOwnAbsent')} />}>
      <ListPopover
        open={open}
        onOpenChange={setOpen}
        label={t('brandsOpen', { keyword: row.keyword.text, count: brands.length })}
        title={t('brandsTitle')}
        subtitle={t('brandsSubtitle', { keyword: row.keyword.text })}
        trigger={
          <>
            <span className="truncate">
              {rivals
                .slice(0, NAMES_SHOWN)
                .map((brand) => brand.name)
                .join(', ')}
            </span>
            {rivals.length > NAMES_SHOWN ? (
              <span className="shrink-0 type-label text-foreground-tertiary">+{rivals.length - NAMES_SHOWN}</span>
            ) : null}
          </>
        }
      >
        <BrandRows brands={brands} />
      </ListPopover>
    </MarkedList>
  );
}

/** The rows of a list of ranked brands: place, swatch, name (the own site marked), rank. The popover and the drawer draw them. */
export function BrandRows({ brands }: { brands: readonly RankedBrand[] }): ReactElement {
  const t = useTranslations('rankings.columns');
  return (
    <>
      {brands.map((brand, index) => (
        <ListRow
          key={brand.id}
          place={index + 1}
          own={brand.own}
          main={
            <span className="flex min-w-0 items-center gap-2">
              <EntitySwatch own={brand.own} colorIndex={brand.colorIndex} />
              <span className="truncate type-body text-foreground">{brand.name}</span>
              {brand.own ? <Badge className="shrink-0">{t('brandsYou')}</Badge> : null}
            </span>
          }
          value={<span className="num type-body text-foreground">{formatInteger(brand.rank)}</span>}
        />
      ))}
    </>
  );
}
