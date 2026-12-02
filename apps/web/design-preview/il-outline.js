/**
 * The Outline tab of the page drawer: what the page says to a search engine, in six folding blocks so the tab reads at a
 * glance. A strip of four numbers on top, then Search listing and Headings open (what most people come for), then
 * Languages, Sharing, Structured data and Content, closed with a one-line summary each. Facts only: what is wrong with a
 * page is listed, with a link to the check on the Issues page. The data is outline-data.js.
 */
import { CHECKS } from './issues-data.js';
import { number, outs } from './il-model.js';
import { icon } from './perf-ui.js';
import { el } from './prompts-parts.js';
import { outlineOf, DESCRIPTION_MAX, DESCRIPTION_MIN } from './outline-data.js';
import { TITLE_MAX, TITLE_MIN } from './issues-data.js';

const FOLDED_HEADINGS = 12;
// Which blocks are open. Kept while you step from page to page, so the tab stays as you left it.
const open = new Set(['listing', 'headings']);
// Whether every heading is shown, or the first few
let allHeadings = false;
let shownFor = null;

const TONE = { ok: 'bg-positive-subtle text-positive-text', warning: 'bg-warning-subtle text-warning-text', neutral: 'bg-surface-subtle text-foreground-secondary' };
const plural = (count, word) => `${number(count)} ${word}${count === 1 ? '' : 's'}`;
const pathOf = (url) => new globalThis.URL(url).pathname || '/';

function chip(label, tone = 'neutral') {
  return el('span', `inline-flex h-badge shrink-0 items-center rounded-sm px-1.5 type-label whitespace-nowrap ${TONE[tone]}`, label);
}

/** A finding with the words that explain it and a link to its check on the Issues page. */
function finding(text, checkId, goToCheck) {
  const row = el('div', 'flex items-start gap-2 rounded-md bg-warning-subtle px-2.5 py-2');
  row.append(icon('triangle-alert', 'mt-0.5 size-icon-sm shrink-0 text-warning-text'));
  const words = el('span', 'min-w-0 flex-1 type-body text-foreground', text);
  row.append(words);
  const check = CHECKS.find((candidate) => candidate.id === checkId);
  if (check) {
    const link = el('button', 'shrink-0 type-table text-link hover:underline', 'See in Issues');
    link.type = 'button';
    link.addEventListener('click', () => goToCheck(check.id, check.tab));
    row.append(link);
  }
  return row;
}

/** A folding block: title and a one-line summary always in view, the body behind a click. */
function block(key, title, summary, tone, ...body) {
  // shrink-0: the drawer's body is a column that scrolls, and a block with overflow hidden would otherwise be squeezed
  const wrap = el('section', 'shrink-0 overflow-hidden rounded-lg border border-border bg-surface');
  const head = el('button', 'flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-surface-hover focus-visible:focus-ring-inset');
  head.type = 'button';
  const caret = icon('chevron-down', `size-icon-sm shrink-0 text-foreground-tertiary ${open.has(key) ? '' : '-rotate-90'}`);
  head.append(caret, el('span', 'type-body-strong text-foreground', title), el('span', 'min-w-0 flex-1 truncate type-meta', summary));
  if (tone !== 'neutral') head.append(chip(tone === 'ok' ? 'Fine' : 'To fix', tone));
  const content = el('div', `flex flex-col gap-3 border-t border-border-subtle px-3 py-3 ${open.has(key) ? '' : 'hidden'}`);
  content.append(...body);
  head.setAttribute('aria-expanded', String(open.has(key)));
  head.addEventListener('click', () => {
    const now = !open.has(key);
    if (now) open.add(key); else open.delete(key);
    content.classList.toggle('hidden', !now);
    caret.classList.toggle('-rotate-90', !now);
    head.setAttribute('aria-expanded', String(now));
  });
  wrap.append(head, content);
  return wrap;
}

/** A label and its value on one row; `extra` goes after the value (a chip, a meter). */
function fact(label, value, ...extra) {
  const row = el('div', 'grid grid-cols-[7.5rem_minmax(0,1fr)] items-baseline gap-2');
  const text = el('div', 'flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1');
  if (value !== '') text.append(typeof value === 'string' ? el('span', 'min-w-0 break-words type-body text-foreground', value) : value);
  text.append(...extra);
  row.append(el('span', 'type-label text-foreground-tertiary', label), text);
  return row;
}

/** How full a length is against its limit: a thin bar and the count, in the colour of the verdict. */
function meter(chars, min, max, state) {
  const wrap = el('div', 'flex w-full items-center gap-2');
  const track = el('div', 'h-1 w-24 overflow-hidden rounded-full bg-border-subtle');
  const fill = el('div', `h-full rounded-full ${state === 'ok' ? 'bg-positive' : 'bg-warning'}`);
  fill.style.width = `${Math.min(100, Math.round((chars / max) * 100))}%`;
  track.append(fill);
  const label = { ok: `${chars} characters`, short: `${chars} characters, short of ${min}`, long: `${chars} characters, over ${max}`, missing: 'Missing' }[state];
  wrap.append(track, el('span', `type-meta num ${state === 'ok' ? '' : 'text-warning-text'}`, label));
  return wrap;
}

function strip(outline) {
  const h1 = outline.headings.filter((heading) => heading.level === 1).length;
  const count = (level) => outline.headings.filter((heading) => heading.level === level).length;
  const cell = (label, value, note, warn) => {
    const node = el('div', 'flex min-w-0 flex-col gap-0.5 bg-surface px-3 py-2.5');
    node.append(el('span', 'truncate type-label text-foreground-tertiary', label), el('span', `type-subsection-title num ${warn ? 'text-warning-text' : 'text-foreground'}`, value), el('span', 'truncate type-micro text-foreground-tertiary', note));
    return node;
  };
  const { content } = outline;
  const panel = el('div', 'grid shrink-0 grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border-subtle sm:grid-cols-4');
  panel.append(
    cell('H1', h1 === 0 ? 'None' : String(h1), h1 === 1 ? 'as it should be' : h1 === 0 ? 'missing' : 'more than one', h1 !== 1),
    cell('Headings', number(outline.headings.length), `H2 ${count(2)}, H3 ${count(3)}`, false),
    cell('Words', number(content.words), content.thin ? 'very little text' : `${content.readMinutes} min read`, content.thin),
    cell('Images', number(content.images), content.imagesNoAlt > 0 ? `${content.imagesNoAlt} without alt text` : 'all described', content.imagesNoAlt > 0),
  );
  return panel;
}

function listing(outline, goToCheck) {
  const found = [];
  const { title, description } = outline;
  if (title.state === 'missing') found.push(['The page has no title, so Google writes one from the page.', 'title-missing']);
  if (title.state === 'short') found.push(['The title is short. Add the words people search for.', 'title-short']);
  if (title.state === 'long') found.push(['The title is long and Google will cut it off.', 'title-long']);
  if (description.state === 'missing') found.push(['There is no meta description, so Google writes its own text under the title.', 'description-missing']);
  if (description.state === 'short') found.push(['The meta description is short. Use the room to say what the visitor gets.', null]);
  if (description.state === 'long') found.push(['The meta description is long and Google will cut it off.', null]);
  if (description.duplicate) found.push(['Other pages use this same description.', 'description-duplicate']);
  if (outline.robots.startsWith('noindex')) found.push(['The page tells search engines not to index it.', 'noindex']);
  if (!outline.canonical.self) found.push(['The canonical points to another address, so this page is not the one Google keeps.', 'canonical-elsewhere']);

  // A search result as Google draws it: the address, the title in link colour, two lines of description
  const preview = el('div', 'flex flex-col gap-0.5 rounded-md border border-border-subtle bg-surface-subtle px-3 py-2.5');
  const crumbs = pathOf(outline.url).split('/').filter(Boolean);
  preview.append(el('span', 'truncate type-micro text-foreground-tertiary', ['eventussecurity.com', ...crumbs].join(' › ')));
  const shown = title.text.length > TITLE_MAX ? `${title.text.slice(0, TITLE_MAX - 3).trimEnd()}...` : title.text;
  preview.append(el('span', 'type-body-strong text-link', shown));
  preview.append(description.text
    ? el('span', 'line-clamp-2 type-body text-foreground-secondary', description.text)
    : el('span', 'type-body italic text-foreground-tertiary', 'No description. Google picks a sentence from the page.'));

  const facts = el('div', 'flex flex-col gap-2');
  facts.append(
    fact('Title', '', meter(title.chars, TITLE_MIN, TITLE_MAX, title.state)),
    fact('Description', '', meter(description.chars, DESCRIPTION_MIN, DESCRIPTION_MAX, description.state)),
    fact('Canonical', outline.canonical.self ? 'This page' : outline.canonical.href, chip(outline.canonical.self ? 'Self' : 'Elsewhere', outline.canonical.self ? 'ok' : 'warning')),
    fact('Robots', outline.robots, chip(outline.robots.startsWith('noindex') ? 'Not indexed' : 'Indexable', outline.robots.startsWith('noindex') ? 'warning' : 'ok')),
    fact('Language', outline.languages.htmlLang),
  );
  const summary = found.length === 0 ? 'Title and description are the right length' : `${plural(found.length, 'thing')} to fix`;
  return block('listing', 'Search listing', summary, found.length === 0 ? 'ok' : 'warning', preview, ...found.map(([text, id]) => finding(text, id, goToCheck)), facts);
}

function headings(outline, goToCheck, redraw) {
  const list = el('ol', 'flex flex-col');
  const rows = allHeadings ? outline.headings : outline.headings.slice(0, FOLDED_HEADINGS);
  rows.forEach((heading) => {
    const row = el('li', 'flex items-baseline gap-2 border-b border-border-subtle py-1.5 last:border-b-0');
    // The level is in the badge and in the indent: the H2 under an H1 sits one step in
    row.style.paddingLeft = `${(heading.level - 1) * 16}px`;
    row.append(el('span', `inline-flex h-5 w-7 shrink-0 items-center justify-center rounded-sm type-label ${heading.level === 1 ? 'bg-primary-subtle text-primary-text' : 'bg-surface-subtle text-foreground-secondary'}`, `H${heading.level}`));
    row.append(el('span', `min-w-0 flex-1 break-words ${heading.level === 1 ? 'type-body-strong text-foreground' : heading.level === 2 ? 'type-body text-foreground' : 'type-body text-foreground-secondary'}`, heading.text));
    list.append(row);
  });
  const body = [...outline.headingFlags.map((flag) => finding(flag.text, flag.check, goToCheck)), list];
  if (outline.headings.length > FOLDED_HEADINGS) {
    const toggle = el('button', 'self-start type-table text-link hover:underline', allHeadings ? 'Show fewer headings' : `Show all ${number(outline.headings.length)} headings`);
    toggle.type = 'button';
    // The tab is drawn again on a click: this lets the drawer give focus back to the button
    toggle.dataset.restore = 'headings-toggle';
    toggle.addEventListener('click', () => {
      allHeadings = !allHeadings;
      redraw();
    });
    body.push(toggle);
  }
  const h1 = outline.headings.find((heading) => heading.level === 1);
  const summary = outline.headings.length === 0 ? 'No headings' : `${plural(outline.headings.length, 'heading')}${h1 ? `, H1: ${h1.text}` : ''}`;
  return block('headings', 'Headings', summary, outline.headingFlags.length === 0 ? 'ok' : 'warning', ...body);
}

function languages(outline, goToCheck) {
  const { pairs, xDefault, htmlLang } = outline.languages;
  if (pairs.length === 0) return block('languages', 'Languages', `One language (${htmlLang}), no versions`, 'neutral', el('p', 'type-body text-foreground-secondary', 'The page names no other language versions. That is fine for a site in one language.'));
  const bad = pairs.filter((pair) => !pair.valid);
  const table = el('div', 'flex flex-col');
  pairs.forEach((pair) => {
    const row = el('div', 'grid grid-cols-[5rem_minmax(0,1fr)_auto] items-baseline gap-2 border-b border-border-subtle py-1.5 last:border-b-0');
    row.append(el('span', `type-body-strong num ${pair.valid ? 'text-foreground' : 'text-warning-text'}`, pair.code), el('span', 'min-w-0 break-all type-meta', pathOf(pair.href)), pair.self ? chip('This page', 'neutral') : pair.valid ? el('span') : chip('Wrong code', 'warning'));
    table.append(row);
  });
  const notes = bad.map((pair) => finding(`"${pair.code}" is not a language code Google reads: ${pair.fix}.`, 'hreflang', goToCheck));
  const summary = `${plural(pairs.length - (xDefault ? 1 : 0), 'version')}${xDefault ? ', with x-default' : ', no x-default'}`;
  return block('languages', 'Languages', summary, bad.length > 0 ? 'warning' : 'ok', ...notes, table);
}

function sharing(outline, goToCheck) {
  const { og, twitterCard } = outline.social;
  const missing = og.title === null;
  const rows = el('div', 'flex flex-col gap-2');
  const value = (text) => (text === null ? el('span', 'type-body text-foreground-tertiary', 'Missing') : text);
  rows.append(
    fact('Title', value(og.title)),
    fact('Description', value(og.description ?? (missing || outline.description.text === null ? null : 'Same as the meta description'))),
    fact('Image', value(og.image === null ? null : `${og.image}, 1200 by 630`)),
    fact('Type', value(og.type)),
    fact('X card', value(twitterCard)),
  );
  const body = missing ? [finding('The page has no Open Graph tags, so a shared link has no title or image.', 'social-tags', goToCheck), rows] : [rows];
  return block('sharing', 'Social sharing', missing ? 'No Open Graph tags' : 'Open Graph and X card set', missing ? 'warning' : 'ok', ...body);
}

function structured(outline, goToCheck) {
  const bad = outline.schema.filter((entry) => !entry.ok);
  const list = el('div', 'flex flex-col');
  outline.schema.forEach((entry) => {
    const row = el('div', 'flex items-baseline gap-2 border-b border-border-subtle py-1.5 last:border-b-0');
    row.append(el('span', 'type-body-strong text-foreground', entry.type), el('span', 'min-w-0 flex-1 type-meta', entry.note ?? 'Readable'), chip(entry.ok ? 'Valid JSON' : 'Cannot be read', entry.ok ? 'ok' : 'warning'));
    list.append(row);
  });
  const notes = bad.map((entry) => finding(`The ${entry.type} block has an error: ${entry.note}.`, 'schema-errors', goToCheck));
  return block('structured', 'Structured data', `${plural(outline.schema.length, 'block')}: ${outline.schema.map((entry) => entry.type).join(', ')}`, bad.length > 0 ? 'warning' : 'ok', ...notes, list);
}

function contentBlock(outline, page, goToCheck) {
  const { content } = outline;
  const rows = el('div', 'flex flex-col gap-2');
  rows.append(
    fact('Words', number(content.words), chip(`${content.readMinutes} min read`, 'neutral')),
    fact('Images', number(content.images), content.imagesNoAlt > 0 ? chip(`${content.imagesNoAlt} without alt text`, 'warning') : chip('All have alt text', 'ok')),
    fact('Links out', plural(outs(page.id, 'all').length, 'internal link'), el('span', 'type-meta', 'to other pages of the site')),
  );
  const notes = [];
  if (content.thin) notes.push(finding('The page has very little text. Add what a visitor needs to know, or merge it into a fuller page.', 'thin-content', goToCheck));
  if (content.imagesNoAlt > 0) notes.push(finding(`${plural(content.imagesNoAlt, 'image')} have no alt text, so screen readers and Google cannot tell what they show.`, 'image-alt', goToCheck));
  return block('content', 'Content', `${number(content.words)} words, ${plural(content.images, 'image')}`, notes.length > 0 ? 'warning' : 'ok', ...notes, rows);
}

/**
 * The blocks of the tab for a page. `goToCheck(id, tab)` opens a check of the Issues page; `redraw` draws the tab again
 * (for the "show all headings" switch); `muted` makes a quiet paragraph.
 */
export function outlineTab(page, { goToCheck, redraw, muted, pageById }) {
  // "Show all headings" belongs to the page it was pressed on
  if (shownFor !== page.id) allHeadings = false;
  shownFor = page.id;
  const outline = outlineOf(page);
  if (!outline.readable) {
    const target = outline.redirect ? pageById(outline.redirect) : null;
    return [muted(outline.why === 'redirect'
      ? `This address redirects${target ? ` to ${target.path}` : ' to another page'}, so it has no content of its own. Open the page it leads to for its outline.`
      : `This address answers with ${outline.status}, so there is no page to read.`)];
  }
  const root = [strip(outline), listing(outline, goToCheck), headings(outline, goToCheck, redraw), languages(outline, goToCheck), sharing(outline, goToCheck), structured(outline, goToCheck), contentBlock(outline, page, goToCheck)];
  const crawl = el('p', 'type-meta', 'Read from the stored HTML of the latest crawl, so it shows the page as the crawler saw it.');
  return [...root, crawl];
}
