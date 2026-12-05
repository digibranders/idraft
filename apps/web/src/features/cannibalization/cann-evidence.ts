import { MIN_PAGE_CHECKS, pageToken } from './cann-model';
import type { SeriesRole } from '@/lib/charts/category-chart';
import type { CannKeywordDetail } from '@/lib/api/types';

/**
 * The pure parts of the keyword inspector (docs/33 section 7.2): the pages of one keyword with their letters, and the
 * series the rank chart draws.
 */

export interface PageRef {
  id: string;
  /** `A` is the page to compare with; `+` a page the checks name that the keyword's pages list does not. */
  letter: string;
  /** The chart token that colors the page, the same as the page's table. */
  token: string;
  path: string;
  title: string | null;
  url: string;
  isPrimary: boolean;
  isTarget: boolean;
  isSubResult: boolean;
  /** Checks of the period on which the page ranked. */
  ranked: number;
  share: number;
  bestCount: number;
  median: number | null;
  bestEver: number | null;
}

/** The pages of a keyword in the API's order (A first), then any page only a check or a switch names. */
export function pageRefs(detail: CannKeywordDetail): PageRef[] {
  const known = new Set(detail.keyword.pages.map((page) => page.url_id));
  const own = detail.keyword.pages.map((page): PageRef => ({
    id: page.url_id,
    letter: page.letter,
    token: pageToken(page.letter),
    path: page.path,
    title: page.title,
    url: page.url,
    isPrimary: page.is_primary,
    isTarget: page.is_target,
    isSubResult: page.is_sub_result,
    ranked: page.ranked,
    share: page.share,
    bestCount: page.best_count,
    median: page.median,
    bestEver: page.best_ever,
  }));
  const extra = detail.urls
    .filter((url) => !known.has(url.url_id))
    .map((url): PageRef => ({
      id: url.url_id,
      letter: '+',
      token: pageToken('+'),
      path: url.path,
      title: url.title,
      url: url.url,
      isPrimary: false,
      isTarget: url.url_id === detail.keyword.target_url_id,
      isSubResult: false,
      ranked: 0,
      share: 0,
      bestCount: 0,
      median: null,
      bestEver: null,
    }));
  return [...own, ...extra];
}

/** The pages the keyword's lists name: those ranked on enough checks. */
const competing = (refs: readonly PageRef[]): PageRef[] => refs.filter((ref) => ref.ranked >= MIN_PAGE_CHECKS);

/** The pages the keyword can name as its target: its own list, since a page only a check names has no row to choose. */
export function targetChoices(detail: CannKeywordDetail): PageRef[] {
  return pageRefs(detail).filter((ref) => ref.letter !== '+');
}

/** The names of the groups a keyword is in, in the keyword's order; an id with no group in the list is left out. */
export function groupNames(ids: readonly string[], groups: readonly { id: string; name: string }[]): string[] {
  const names = new Map(groups.map((group) => [group.id, group.name]));
  return ids.flatMap((id) => names.get(id) ?? []);
}

// -------------------------------------------------------------------------------------------------
// Rank by page

/** The color role of a page letter, matching `pageToken`: A the brand color, B to F the palette, later pages the quiet one. */
export function roleOfLetter(letter: string): SeriesRole {
  const index = 'ABCDEF'.indexOf(letter);
  if (letter.length !== 1 || index < 0) return { kind: 'other' };
  if (index === 0) return { kind: 'brand' };
  return { kind: 'palette', index: (index + 1) as 2 | 3 | 4 | 5 | 6 };
}

export interface RankLine {
  page: PageRef;
  /** One rank per check; `null` where the page did not rank or the check could not be read. */
  values: (number | null)[];
}

/** One line per page that ranked on enough checks, over the checks of the period. */
export function rankLines(detail: CannKeywordDetail, refs: readonly PageRef[]): { dates: string[]; lines: RankLine[] } {
  const lines = competing(refs)
    .filter((ref) => 'ABCDEF'.includes(ref.letter))
    .map((page) => ({
      page,
      values: detail.checks.map((check) =>
        check.readable ? (check.ranks.find((rank) => rank.url_id === page.id)?.rank ?? null) : null,
      ),
    }));
  return { dates: detail.checks.map((check) => check.date), lines };
}
