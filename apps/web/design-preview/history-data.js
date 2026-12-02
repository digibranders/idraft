/**
 * The history of one page: what the History tab of the page drawer shows (il-history.js). Three kinds of date, kept apart
 * because they answer different questions and are not equally reliable:
 *   last edited         the date the page declares about itself (JSON-LD dateModified, article:modified_time or the sitemap's
 *                       lastmod). Set by the site's CMS, so it is the real edit date on a site that fills it in.
 *   last change seen    the first crawl whose text differs from the crawl before it. Found by checknext, so it is only as exact
 *                       as the crawl schedule, but it needs nothing from the site.
 *   Google crawled      Search Console's URL Inspection gives the date Google last fetched the page (pages in Monitoring).
 * The HTTP Last-Modified header is shown as ignored: on a site behind a cache every page reports the time of the last cache
 * rebuild (measured on eventussecurity.com on 2026-11-27: all pages 26 Nov, 11:10 to 11:58, while their own dateModified
 * ranged from August to November).
 *
 * A change is found by comparing the text of the page between two crawls with scripts, styles, comments and the site
 * template (menus, footers) left out, so a rebuild that changes nothing on the page shows no change, and a template change
 * shows once as "site-wide" instead of as an edit to every page.
 *
 * Sample data: the same page always gives the same history. The real app keeps a small snapshot of a page (headings, title,
 * description, text hash, link counts) only when its content hash changes, so history starts at the first crawl that kept one.
 */
import { outlineOf } from './outline-data.js';

const DAY = 86_400_000;
export const SNAPSHOTS = 6;
/** The crawl (0 is the oldest of the six) in which the menu and footer of the whole site changed. */
export const TEMPLATE_AT = 3;

/** A stable number from 0 to 999 for a text (the same hash as the Issues checks use). */
function bucket(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return (hash >>> 0) % 1000;
}

/** The dates of the six weekly crawls, oldest first, the last one on `end`. */
export const snapshotDates = (end) => Array.from({ length: SNAPSHOTS }, (_, index) => new Date(end.getTime() - (SNAPSHOTS - 1 - index) * 7 * DAY));

const REMOVED_HEADINGS = ['Customer testimonials', 'Our partners', 'Request a callback', 'Latest news'];

/** One to three edits of the page's text, written the way the Issues and Outline tabs name things. */
function changesFor(page, outline, seed) {
  const list = [];
  const kinds = ['title', 'description', 'heading-added', 'heading-removed', 'words', 'links'];
  const take = 1 + (seed % 3);
  for (let at = 0; list.length < take && at < kinds.length; at += 1) {
    const kind = kinds[(seed + at * 5) % kinds.length];
    if (list.some((entry) => entry.type === kind)) continue;
    const small = (seed >> (at + 1)) % 9;
    if (kind === 'title') list.push({ type: 'title', label: 'Title changed', before: page.title.includes('|') ? page.title.replace(/\s*\|.*$/, '') : `${page.title} | Eventus Security`, after: page.title });
    else if (kind === 'description') list.push({ type: 'description', label: 'Meta description changed', before: 'Eventus Security managed security services for your team.', after: outline.description?.text ?? 'A new description that says what the visitor gets.' });
    else if (kind === 'heading-added') {
      const headings = outline.headings.filter((heading) => heading.level === 2);
      if (headings.length > 0) list.push({ type: 'heading-added', label: 'Heading added', level: 2, after: headings[seed % headings.length].text });
    } else if (kind === 'heading-removed') list.push({ type: 'heading-removed', label: 'Heading removed', level: 2, before: REMOVED_HEADINGS[seed % REMOVED_HEADINGS.length] });
    else if (kind === 'words') {
      const delta = (30 + small * 45) * (seed % 4 === 0 ? -1 : 1);
      list.push({ type: 'words', label: delta > 0 ? `Text grew by ${delta} words` : `Text shrank by ${-delta} words`, delta });
    } else {
      const added = 1 + (small % 4);
      list.push({ type: 'links', label: `${added} internal ${added === 1 ? 'link' : 'links'} added`, delta: added });
    }
  }
  return list.length > 0 ? list : [{ type: 'words', label: 'Text grew by 60 words', delta: 60 }];
}

/**
 * The history of a page, or `{ readable: false, why }` for a page with no content (an error or a redirect).
 * `end` is the date of the crawl in view and `tracked` says whether the page is in Monitoring (Google's crawl date is read
 * for those pages only).
 */
export function historyOf(page, { end, tracked }) {
  if (page.status >= 300 && page.status < 400) return { readable: false, why: 'redirect' };
  if (page.status !== 200) return { readable: false, why: 'error', status: page.status };
  const dates = snapshotDates(end);
  const outline = outlineOf(page);
  const seed = bucket(`history:${page.path}`);
  // About one page in seven is newer than the oldest snapshot
  const firstAt = bucket(`first:${page.path}`) < 140 ? 1 + (seed % 4) : 0;
  const versions = [{ at: firstAt, date: dates[firstAt], kind: 'first', changes: [] }];
  for (let at = firstAt + 1; at < SNAPSHOTS; at += 1) {
    if (bucket(`change:${page.path}:${at}`) < 170) versions.push({ at, date: dates[at], kind: 'content', changes: changesFor(page, outline, bucket(`what:${page.path}:${at}`)) });
    else if (at === TEMPLATE_AT) versions.push({ at, date: dates[at], kind: 'template', changes: [] });
  }
  versions.reverse();
  const lastContent = versions.find((version) => version.kind === 'content') ?? null;

  const none = bucket(`declared:${page.path}`) < 100;
  const source = bucket(`source:${page.path}`) < 300 ? 'Sitemap lastmod' : 'JSON-LD dateModified';
  // The CMS stamps the edit when it is made, a few days before the crawl that sees it
  const editedAt = lastContent ? new Date(lastContent.date.getTime() - (1 + (seed % 5)) * DAY) : new Date(end.getTime() - (60 + (seed % 240)) * DAY);
  const crawledAt = tracked ? new Date(end.getTime() - (1 + (seed % 12)) * DAY) : null;
  return {
    readable: true,
    versions,
    changes: versions.filter((version) => version.kind === 'content').length,
    firstSeen: dates[firstAt],
    historyStarts: dates[0],
    lastChange: lastContent?.date ?? null,
    declared: none ? null : { date: editedAt, source },
    google: crawledAt ? { crawledAt, behind: lastContent !== null && crawledAt < lastContent.date } : null,
    // What the header says on every page of a cached site: the time of the last cache rebuild
    header: new Date(end.getTime() + 11 * 3_600_000),
  };
}
