import type { EngineCode } from '@/lib/api/types';

/**
 * The id of a Fan-out query drawer in the address: `inspect=fanout-query:<engine>:<normalized text, URI encoded>`. The
 * encoding keeps the id free of spaces, which the inspector refuses, and of a second meaning for `:`.
 * Known limit: the inspector holds ids of at most 200 characters, so a fan-out query whose encoded text passes that
 * cannot be opened as a drawer.
 */
export const queryTargetId = (engine: EngineCode, normalizedText: string): string =>
  `${engine}:${encodeURIComponent(normalizedText)}`;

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
    const text = decodeURIComponent(id.slice(at + 1));
    return text === '' ? null : { engine: id.slice(0, at), text };
  } catch {
    // A stray `%` is not an encoding: the address opens nothing
    return null;
  }
}
