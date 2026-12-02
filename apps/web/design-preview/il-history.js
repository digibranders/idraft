/**
 * The History tab of the page drawer: when the page was last edited, when checknext first saw it, what changed in each crawl
 * and whether Google has seen the latest change. A strip of four dates on top, a warning when Google has not crawled the
 * page since its last change, then a timeline of the crawls (newest first, the latest change open), then a folded note on
 * how each date is read. The data is history-data.js.
 */
import { icon } from './perf-ui.js';
import { el } from './prompts-parts.js';
import { historyOf } from './history-data.js';

const FORMAT = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
const FORMAT_TIME = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const dateText = (date) => FORMAT.format(date);

// Which timeline rows are open: the newest change by default, kept while you step from page to page
const open = new Set();
let openFor = null;

const KIND = {
  content: { label: 'Content change', look: 'bg-primary-subtle text-primary-text' },
  template: { label: 'Site-wide change', look: 'bg-surface-subtle text-foreground-secondary' },
  first: { label: 'First seen', look: 'bg-positive-subtle text-positive-text' },
};

const badge = (kind) => el('span', `inline-flex h-badge shrink-0 items-center rounded-sm px-1.5 type-label whitespace-nowrap ${KIND[kind].look}`, KIND[kind].label);

function strip(history) {
  const cell = (label, value, note, warn) => {
    const node = el('div', 'flex min-w-0 flex-col gap-0.5 bg-surface px-3 py-2.5');
    node.append(el('span', 'truncate type-label text-foreground-tertiary', label), el('span', `type-subsection-title num ${warn ? 'text-warning-text' : value === 'None' ? 'text-foreground-tertiary' : 'text-foreground'}`, value), el('span', 'truncate type-micro text-foreground-tertiary', note));
    return node;
  };
  const panel = el('div', 'grid shrink-0 grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border-subtle sm:grid-cols-4');
  panel.append(
    cell('Last edited', history.declared ? dateText(history.declared.date) : 'None', history.declared ? `from ${history.declared.source}` : 'the page declares no date', false),
    cell('Last change seen', history.lastChange ? dateText(history.lastChange) : 'None', history.lastChange ? `${history.changes} ${history.changes === 1 ? 'change' : 'changes'} in the crawls kept` : `since ${dateText(history.historyStarts)}`, false),
    cell('First seen', dateText(history.firstSeen), history.firstSeen > history.historyStarts ? 'a new page' : `history starts ${dateText(history.historyStarts)}`, false),
    cell('Google crawled', history.google ? dateText(history.google.crawledAt) : 'None', history.google ? (history.google.behind ? 'before the last change' : history.lastChange ? 'after the last change' : 'from Search Console') : 'read for pages in Monitoring', Boolean(history.google?.behind)),
  );
  return panel;
}

function warning(text) {
  const row = el('div', 'flex shrink-0 items-start gap-2 rounded-md bg-warning-subtle px-2.5 py-2');
  row.append(icon('triangle-alert', 'mt-0.5 size-icon-sm shrink-0 text-warning-text'), el('span', 'min-w-0 flex-1 type-body text-foreground', text));
  return row;
}

function changeRow(change) {
  const row = el('li', 'flex flex-col gap-0.5');
  const head = el('div', 'flex items-baseline gap-2');
  if (change.level) head.append(el('span', `inline-flex h-5 w-7 shrink-0 items-center justify-center rounded-sm type-label ${change.type === 'heading-added' ? 'bg-positive-subtle text-positive-text' : 'bg-negative-subtle text-negative-text'}`, `H${change.level}`));
  head.append(el('span', 'type-body-strong text-foreground', change.label));
  row.append(head);
  if (change.type === 'heading-added') row.append(el('span', 'break-words type-body text-foreground-secondary', change.after));
  if (change.type === 'heading-removed') row.append(el('span', 'break-words type-body text-foreground-secondary line-through', change.before));
  if (change.type === 'title' || change.type === 'description') {
    row.append(el('span', 'break-words type-body text-foreground-tertiary line-through', change.before), el('span', 'break-words type-body text-foreground', change.after));
  }
  return row;
}

function version(entry, key, history) {
  const wrap = el('li', 'flex shrink-0 flex-col border-b border-border-subtle last:border-b-0');
  const detail = entry.kind !== 'first';
  const head = el(detail ? 'button' : 'div', `flex w-full items-center gap-2 py-2.5 text-left ${detail ? 'hover:bg-surface-hover focus-visible:focus-ring-inset' : ''}`);
  if (detail) {
    head.type = 'button';
    head.setAttribute('aria-expanded', String(open.has(key)));
  }
  const caret = detail ? icon('chevron-down', `size-icon-sm shrink-0 text-foreground-tertiary ${open.has(key) ? '' : '-rotate-90'}`) : el('span', 'size-icon-sm shrink-0');
  const summary = {
    content: entry.changes.map((change) => change.label.toLowerCase()).join(', '),
    template: 'Menu and footer changed on every page. The content of this page did not.',
    first: history.firstSeen > history.historyStarts ? 'The first crawl that found this page.' : 'The oldest crawl checknext kept a snapshot of.',
  }[entry.kind];
  head.append(caret, el('span', 'w-24 shrink-0 type-body-strong num text-foreground', dateText(entry.date)), badge(entry.kind), el('span', 'min-w-0 flex-1 truncate type-meta', summary));
  wrap.append(head);
  if (entry.kind === 'content') {
    const list = el('ul', `flex flex-col gap-2.5 pb-3 pl-9 ${open.has(key) ? '' : 'hidden'}`);
    list.append(...entry.changes.map(changeRow));
    wrap.append(list);
    head.addEventListener('click', () => {
      const now = !open.has(key);
      if (now) open.add(key); else open.delete(key);
      list.classList.toggle('hidden', !now);
      caret.classList.toggle('-rotate-90', !now);
      head.setAttribute('aria-expanded', String(now));
    });
  } else if (entry.kind === 'template') {
    const note = el('p', `pb-3 pl-9 type-meta ${open.has(key) ? '' : 'hidden'}`, 'checknext leaves the site template out when it compares pages, so a change to the menu or footer shows once here and not as an edit to each page.');
    wrap.append(note);
    head.addEventListener('click', () => {
      const now = !open.has(key);
      if (now) open.add(key); else open.delete(key);
      note.classList.toggle('hidden', !now);
      caret.classList.toggle('-rotate-90', !now);
      head.setAttribute('aria-expanded', String(now));
    });
  }
  return wrap;
}

function howRead(history) {
  const rows = [
    ['Last edited', 'The date the page declares about itself (JSON-LD dateModified, article:modified_time or the sitemap lastmod). It is the real edit date on a site that fills it in.'],
    ['Last change seen', 'The first crawl whose text differs from the crawl before. Scripts, styles and the site template are left out, so a rebuild that changes nothing on the page shows no change. It is only as exact as the crawl schedule.'],
    ['Google crawled', "Read from Search Console's URL Inspection for the pages in Monitoring."],
    ['Not used', `The Last-Modified header of the page (${FORMAT_TIME.format(history.header)}). On a site behind a cache every page reports the time of the last cache rebuild, so it says nothing about the page.`],
  ];
  const list = el('dl', 'flex flex-col gap-2');
  rows.forEach(([term, text]) => {
    const row = el('div', 'grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2');
    row.append(el('dt', 'type-label text-foreground-tertiary', term), el('dd', 'type-body text-foreground-secondary', text));
    list.append(row);
  });
  const wrap = el('section', 'shrink-0 overflow-hidden rounded-lg border border-border bg-surface');
  const head = el('button', 'flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-surface-hover focus-visible:focus-ring-inset');
  head.type = 'button';
  head.setAttribute('aria-expanded', 'false');
  const caret = icon('chevron-down', 'size-icon-sm shrink-0 -rotate-90 text-foreground-tertiary');
  head.append(caret, el('span', 'type-body-strong text-foreground', 'How these dates are read'));
  const body = el('div', 'hidden border-t border-border-subtle px-3 py-3');
  body.append(list);
  head.addEventListener('click', () => {
    const now = body.classList.contains('hidden');
    body.classList.toggle('hidden', !now);
    caret.classList.toggle('-rotate-90', !now);
    head.setAttribute('aria-expanded', String(now));
  });
  wrap.append(head, body);
  return wrap;
}

/** The date of the crawl in view, from its label ("14 Nov 2026, 02:10"). */
export function crawlDate(crawl) {
  const found = /(\d{1,2}) (\w{3}) (\d{4})/.exec(crawl.when);
  return found ? new Date(`${found[1]} ${found[2]} ${found[3]} 12:00 UTC`) : new Date();
}

/** The blocks of the tab for a page. `muted` makes a quiet paragraph; `crawl` is the crawl in view; `tracked` says whether the page is in Monitoring. */
export function historyTab(page, { crawl, tracked, muted }) {
  const history = historyOf(page, { end: crawlDate(crawl), tracked });
  if (!history.readable) return [muted(history.why === 'redirect' ? 'This address redirects, so it has no content of its own to follow. Open the page it leads to.' : `This address answers with ${history.status}, so there is no page to follow.`)];
  if (openFor !== page.id) {
    open.clear();
    const newest = history.versions.find((entry) => entry.kind === 'content');
    if (newest) open.add(`${page.id}:${newest.at}`);
    openFor = page.id;
  }
  const blocks = [strip(history)];
  if (history.google?.behind) blocks.push(warning(`Google last crawled this page on ${dateText(history.google.crawledAt)}, before the change of ${dateText(history.lastChange)}. Ask Google to crawl it again in Search Console.`));
  const list = el('ol', 'flex shrink-0 flex-col');
  list.setAttribute('aria-label', 'Crawls of this page, newest first');
  history.versions.forEach((entry) => list.append(version(entry, `${page.id}:${entry.at}`, history)));
  const foot = el('p', 'type-meta', `History starts on ${dateText(history.historyStarts)}, the first crawl checknext kept a snapshot of the page. Older changes cannot be known.`);
  blocks.push(list, howRead(history), foot);
  return blocks;
}
