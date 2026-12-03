import type { MetricDeltaInput } from '@/lib/format';
import type { Schemas } from '@/lib/api/types';

/**
 * What the AI referral visits card knows how to say about the `fp/ai-referrals` answer, as pure functions (WP-69,
 * docs/ai-visibility/contracts/fp-ai-referrals.md): which situation the answer is in, the bars of one classifier,
 * and the change of a row against the compared period. Nothing here reads the page.
 */

export type ReferralsResponse = Schemas['AiReferralsResponse'];
export type ReferralRow = Schemas['AiReferralRow'];

/**
 * The two ways the API counts a visit as coming from an AI platform. The page shows the GA4 channel only (owner's
 * decision, 2026-12-03); the model keeps both so the route's answer is read as it is sent.
 */
export type Classifier = 'own_rules' | 'ga4_ai_assistant_channel';
export const DEFAULT_CLASSIFIER: Classifier = 'ga4_ai_assistant_channel';

/** The platforms whose visits Google Analytics cannot tell apart from Google organic (the info text says so). */
const NOT_MEASURED: readonly string[] = ['google_ai_mode', 'google_ai_overview'];

/** Whether the visits are measured for the one platform the page is on (`null` for more than one): the card's own gate. */
export const referralsMeasured = (platform: string | null): boolean =>
  platform === null || !NOT_MEASURED.includes(platform);

/** The numbers of one classifier; a count the API leaves null is unknown, never 0. */
interface CountsLike {
  sessions: number | null;
  engaged_sessions: number | null;
}
interface ValueLike extends CountsLike {
  previous: CountsLike | null;
}

/**
 * Where the answer stands. `zero` is the only place the card says there were no visits: Google Analytics was read for
 * the whole period and no row is an AI platform's. Anything less than the whole period is not zero.
 * - `not_connected`: the project has no live GA4 property.
 * - `not_collected`: a property is linked and no sync run has finished.
 * - `before_period_end`: nothing is listed, and the period is not collected in full: what is collected stops at `through`,
 *   and starts at `since` when that is after the start of the period (`null` when it is not).
 * - `rows`: visits to show; `through` is the last collected day when the period is not collected in full, else `null`,
 *   and `since` is as above.
 */
export type ReferralsStanding =
  | { kind: 'not_connected' }
  | { kind: 'not_collected' }
  | { kind: 'zero' }
  | { kind: 'before_period_end'; through: string; since: string | null }
  | { kind: 'rows'; through: string | null; since: string | null };

/**
 * The one place that decides between a real zero and visits not collected: the route's `meta.window_collected` (every
 * day of the period is stored; a period that ends today needs yesterday, as a pull ends yesterday).
 */
export function referralsStanding(response: ReferralsResponse): ReferralsStanding {
  const { meta, data } = response;
  if (!meta.connected) return { kind: 'not_connected' };
  const through = meta.collected_through;
  if (through === null) return { kind: 'not_collected' };
  // The first collected day matters only when it is after the start of the period: the days before it were never read
  const since = meta.collected_since !== null && meta.collected_since > meta.window.from ? meta.collected_since : null;
  if (data.length === 0) {
    return meta.window_collected ? { kind: 'zero' } : { kind: 'before_period_end', through, since };
  }
  return { kind: 'rows', through: meta.window_collected ? null : through, since };
}

/** The platforms Google Analytics tells apart, by the code the API sends (docs/18 section 7.4). */
const NAMES: Readonly<Record<string, string>> = {
  chatgpt: 'ChatGPT',
  gemini: 'Gemini',
  claude: 'Claude',
  perplexity: 'Perplexity',
  copilot: 'Copilot',
  deepseek: 'DeepSeek',
  grok: 'Grok',
  meta_ai: 'Meta AI',
  mistral: 'Mistral',
  you: 'You.com',
  duckassist: 'DuckAssist',
};

/** The engine code whose mark the platform shows; a platform without one shows its name alone. */
const MARKS: Readonly<Record<string, string>> = { chatgpt: 'chatgpt_web', gemini: 'gemini_web' };

/**
 * The GA4 channel rows are keyed by the lowercased visit source (`chatgpt.com`), not by the platform code: the sources
 * Google Analytics files under its AI Assistant channel, by the platform they belong to. A source not listed keeps its
 * own key, so it is drawn as the source it is.
 */
const SOURCES: Readonly<Record<string, string>> = {
  'chatgpt.com': 'chatgpt',
  'chat.openai.com': 'chatgpt',
  'gemini.google.com': 'gemini',
  'bard.google.com': 'gemini',
  'perplexity.ai': 'perplexity',
  'claude.ai': 'claude',
  'copilot.microsoft.com': 'copilot',
  'chat.deepseek.com': 'deepseek',
  'grok.com': 'grok',
  'meta.ai': 'meta_ai',
  'chat.mistral.ai': 'mistral',
  'you.com': 'you',
  'duckduckgo.com': 'duckassist',
};

/** The platform code of a row key: a visit source maps to its platform, a platform code is itself. */
const assistantCode = (key: string): string => {
  const source = key.replace(/^www\./, '');
  return Object.hasOwn(SOURCES, source) ? (SOURCES[source] ?? key) : key;
};

const titleCase = (code: string): string =>
  code
    .split(/[_\s]+/)
    .filter((part) => part !== '')
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(' ');

/** The name of a platform code; a code the map does not know is its words in title case. */
export const assistantName = (key: string): string => {
  const code = assistantCode(key);
  return Object.hasOwn(NAMES, code) ? (NAMES[code] ?? code) : titleCase(code);
};

/** The engine code of the mark a platform shows, or `null`. */
export const assistantMark = (key: string): string | null => {
  const code = assistantCode(key);
  return Object.hasOwn(MARKS, code) ? (MARKS[code] ?? null) : null;
};

/** One bar: a platform with its visits under the chosen classifier, and the change against the compared period. */
export interface ReferralBar {
  key: string;
  name: string;
  sessions: number;
  /** The engaged visits; `null` when the API gives no count for them (never 0). */
  engaged: number | null;
  /** The same count over the compared period; `null` when it is not known (never 0). */
  previous: number | null;
}

/** A sum of counts that is unknown as soon as one of them is, so a joined bar never shows a partial figure as whole. */
const sumKnown = (first: number | null, second: number | null): number | null =>
  first === null || second === null ? null : first + second;

/** The count of a value, `null` when the classifier has no row or the count is unknown. */
export const sessionsOf = (value: CountsLike | null): number | null => (value === null ? null : value.sessions);

const valueOf = (row: ReferralRow, classifier: Classifier): ValueLike | null => row[classifier];

/** Largest first, then by name, so equal counts keep a steady order. Sources of one platform are one bar. */
export function referralBars(rows: readonly ReferralRow[], classifier: Classifier): ReferralBar[] {
  const joined = new Map<string, ReferralBar>();
  for (const row of rows) {
    const value = valueOf(row, classifier);
    const sessions = sessionsOf(value);
    if (value === null || sessions === null) continue;
    const key = assistantCode(row.key);
    const bar: ReferralBar = {
      key,
      name: assistantName(key),
      sessions,
      engaged: value.engaged_sessions,
      previous: sessionsOf(value.previous),
    };
    const same = joined.get(key);
    joined.set(
      key,
      same === undefined
        ? bar
        : {
            ...bar,
            sessions: same.sessions + sessions,
            engaged: sumKnown(same.engaged, bar.engaged),
            previous: sumKnown(same.previous, bar.previous),
          },
    );
  }
  return [...joined.values()].sort(
    (first, second) => second.sessions - first.sessions || first.name.localeCompare(second.name),
  );
}

/** The visits of every platform one classifier counts: the sum of its bars. `null` when it counts no platform, never 0. */
export function referralsTotal(rows: readonly ReferralRow[], classifier: Classifier): number | null {
  const bars = referralBars(rows, classifier);
  return bars.length === 0 ? null : bars.reduce((sum, bar) => sum + bar.sessions, 0);
}

/** The change in visits of one classifier's value against the compared period; `null` when either count is unknown. */
export function valueChange(value: ValueLike | null): MetricDeltaInput | null {
  const sessions = sessionsOf(value);
  const previous = value === null ? null : sessionsOf(value.previous);
  if (sessions === null || previous === null) return null;
  return { value: sessions - previous, unit: 'count', polarity: 'higher_is_better', isDetectable: null };
}

/** The change of a bar in visits; no input when nothing is compared, so no change is drawn. */
export function referralChange(bar: ReferralBar): MetricDeltaInput | null {
  if (bar.previous === null) return null;
  return { value: bar.sessions - bar.previous, unit: 'count', polarity: 'higher_is_better', isDetectable: null };
}
