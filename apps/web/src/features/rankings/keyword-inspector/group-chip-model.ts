export interface GroupChipView {
  /** The first group's path, as the chip's text. */
  first: string;
  /** How many more groups the keyword is in; the chip adds "+N" when it is above 0. */
  more: number;
  /** Every group, for the tooltip. */
  all: string;
}

/** What the drawer's group chip shows for a keyword's groups; null when it is in none, so no chip is drawn. */
export function groupChipOf(groups: readonly { path: string }[]): GroupChipView | null {
  const [first] = groups;
  if (first === undefined) return null;
  return { first: first.path, more: groups.length - 1, all: groups.map((group) => group.path).join(', ') };
}
