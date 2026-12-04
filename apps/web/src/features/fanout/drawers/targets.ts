import type { EngineCode } from '@/lib/api/types';

/**
 * The id of a Fan-out query drawer in the address: `inspect=fanout-query:<engine>:<normalized text>`. The text keeps
 * its letters as they are, a space is `_`, and only `%`, `_` and other white space are percent encoded: the inspector
 * refuses white space, and the address encodes a `%` a second time, so a plain `encodeURIComponent` would triple the
 * length of every space. A `:` in the text needs no encoding, as the engine ends at the first one.
 * Known limit: the inspector holds ids of at most 200 characters, so a fan-out query whose text passes that cannot be
 * opened as a drawer.
 */
export const queryTargetId = (engine: EngineCode, normalizedText: string): string =>
  `${engine}:${normalizedText.replace(/[%_\s]/g, (char) => (char === ' ' ? '_' : char === '_' ? '%5F' : encodeURIComponent(char)))}`;

export interface QueryTarget {
  engine: string;
  /** The normalized text of the fan-out query. */
  text: string;
}

/** The engine and the normalized text an id names; `null` for an id that is not one (a hand-edited address). */
export function parseQueryTargetId(id: string): QueryTarget | null {
  const at = id.indexOf(':');
  if (at <= 0) return null;
  try {
    const text = decodeURIComponent(id.slice(at + 1).replaceAll('_', ' '));
    return text === '' ? null : { engine: id.slice(0, at), text };
  } catch {
    // A stray `%` is not an encoding: the address opens nothing
    return null;
  }
}
