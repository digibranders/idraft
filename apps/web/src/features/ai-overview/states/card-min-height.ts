/**
 * The smallest height of each Overview card. A card keeps its place and its height whatever the Platform and Group say,
 * so the cards below it do not jump when the scope changes; so the value is the height of the card's own content in
 * the fullest scope (All platforms, All groups), and no more: a minimum above that leaves the empty strip under the
 * card that the cards of a row then share. The values are the design preview's (`MIN_HEIGHT` in `aiov-registry.js`),
 * measured on each card at the widths a layout gives it (a third, a half, two thirds, the full width) and taken as the
 * smallest of them, so no width leaves space below; a card that is narrower, or has a longer list, grows past it. Stacked
 * on a phone the cards are as tall as their content, so no class applies there. The group heat map has no smallest
 * height: its rows are the groups the project has. The Top brands cards and Top cited domains hold ten bars and no
 * more: your own row, added under them when you are outside the ten, makes the row of three grow by that one row.
 *
 * A card puts `cardMinHeight(type)` on its outermost element, and so does `ScopeUnavailableCard`. The class names are
 * written out whole, because Tailwind reads them from the source.
 */
const MIN_HEIGHT: Readonly<Record<string, string>> = {
  'ai.visibility_split': 'xl:min-h-50.75',
  'ai.rate_trend_by_engine': 'md:min-h-99',
  'ai.outcome_mix': 'md:min-h-81.5',
  // The three tops of the row (ten bars each) keep one height
  'ai.top_mentioned_brands': 'md:min-h-116.5',
  'ai.top_recommended_brands': 'md:min-h-116.5',
  'ai.sov_over_time': 'md:min-h-86.5',
  'ai.lost_to_competitor': 'md:min-h-62.75',
  'ai.topic_extremes': 'md:min-h-126.5',
  'sources.top_domains': 'md:min-h-116.5',
  'ai.citation_share_by_domain_type': 'md:min-h-74.5',
  'sources.own_pages': 'md:min-h-76.5',
  'ai.unlinked_mentions': 'md:min-h-117.75',
  'ai.position_distribution': 'md:min-h-101.5',
  'ai.sentiment_by_engine': 'md:min-h-91',
  'traffic.ai_referrals': 'md:min-h-130 xl:min-h-75.5',
  'ai.fanout_top': 'md:min-h-78.75',
  'activity.key_changes': 'md:min-h-87.5',
  'ops.answer_calendar': 'md:min-h-53.5',
};

/** The class that gives a card its smallest height; none for a card the preview does not size. */
export function cardMinHeight(type: string): string {
  return Object.hasOwn(MIN_HEIGHT, type) ? (MIN_HEIGHT[type] ?? '') : '';
}
