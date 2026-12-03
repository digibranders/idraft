/**
 * The domain a person types to add a brand (WP-79 D-8), cut to its domain as the API cuts it (WP-78 section 3): scheme,
 * `www.`, port, path, query and a trailing dot dropped, lower case. The API checks the same again; this is for the message
 * under the field while typing.
 */

/** `example.com`, `a-b.co.uk`: labels of letters, digits and hyphens, a last label of two letters or more. */
const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** The domain of what was typed, or `null` when it is not a host name. */
export function domainOf(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === '') return null;
  const withoutScheme = trimmed.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  const host = (withoutScheme.split(/[/?#]/)[0] ?? '')
    .replace(/:\d+$/, '')
    .replace(/\.$/, '')
    .replace(/^www\./, '');
  return HOST.test(host) ? host : null;
}

export type BrandProblem = 'empty' | 'invalid' | 'own' | 'duplicate' | 'limit';
export type BrandCheck = { ok: true; domain: string } | { ok: false; problem: BrandProblem };

export interface BrandContext {
  /** The domain of the project's own site. */
  ownSite: string;
  /** Every domain on the list. */
  domains: readonly string[];
  /** How many brands were added, and the most that can be. */
  added: number;
  limit: number;
}

/** Whether `raw` can be added: a domain that is not the own site, not on the list, with room left. */
export function checkBrand(raw: string, context: BrandContext): BrandCheck {
  if (raw.trim() === '') return { ok: false, problem: 'empty' };
  const domain = domainOf(raw);
  if (domain === null) return { ok: false, problem: 'invalid' };
  if (domain === context.ownSite) return { ok: false, problem: 'own' };
  if (context.domains.includes(domain)) return { ok: false, problem: 'duplicate' };
  if (context.added >= context.limit) return { ok: false, problem: 'limit' };
  return { ok: true, domain };
}
