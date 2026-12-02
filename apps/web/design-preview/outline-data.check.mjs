/* global console */
/**
 * Self-check of the Outline data (outline-data.js): run `node design-preview/outline-data.check.mjs` from apps/web.
 * It reads every page of the sample crawl and checks that an outline is stable, agrees with the Issues checks, and is
 * shaped the way the Outline tab draws it.
 */
import assert from 'node:assert/strict';
import { pages } from './il-data.js';
import { isMarked } from './issues-data.js';
import { DESCRIPTION_MAX, outlineOf } from './outline-data.js';

const live = pages.filter((page) => page.status === 200);
assert.ok(live.length > 20, 'the sample crawl has live pages');

for (const page of live) {
  const outline = outlineOf(page);
  assert.equal(outline.readable, true, page.path);
  assert.deepEqual(outlineOf(page), outline, `${page.path} gives the same outline twice`);
  const h1 = outline.headings.filter((heading) => heading.level === 1).length;
  assert.equal(h1 === 0, isMarked('h1-missing', page), `${page.path}: H1 count agrees with the Issues check`);
  assert.equal(outline.description.text === null, isMarked('description-missing', page), `${page.path}: description agrees with the Issues check`);
  assert.equal(outline.content.thin, isMarked('thin-content', page), `${page.path}: thin content agrees`);
  assert.equal(outline.social.og.title === null, isMarked('social-tags', page), `${page.path}: sharing tags agree`);
  assert.equal(outline.headingFlags.some((flag) => flag.key === 'h1-missing'), h1 === 0, `${page.path}: the flag follows the count`);
  assert.ok(outline.headings.every((heading) => heading.level >= 1 && heading.level <= 6 && heading.text.length > 0), `${page.path}: headings are filled`);
  assert.ok(outline.content.imagesNoAlt <= outline.content.images, `${page.path}: no more bare images than images`);
  if (outline.description.text) assert.ok(outline.description.chars > 0 && outline.description.chars < DESCRIPTION_MAX + 80, `${page.path}: description length is sensible`);
}

// The cases the tab must show all exist in the sample
const outlines = live.map(outlineOf);
assert.ok(outlines.some((outline) => outline.headingFlags.some((flag) => flag.key === 'h1-missing')), 'a page without an H1');
assert.ok(outlines.some((outline) => outline.headingFlags.some((flag) => flag.key === 'skipped')), 'a page that skips a heading level');
assert.ok(outlines.some((outline) => outline.description.state === 'long'), 'a description that is too long');
assert.ok(outlines.some((outline) => outline.languages.pairs.length > 0), 'a page with language versions');
assert.ok(outlines.some((outline) => outline.languages.pairs.some((pair) => !pair.valid)), 'a language code that is wrong');
assert.ok(outlines.some((outline) => outline.schema.some((block) => !block.ok)), 'structured data that cannot be read');

// Robots and canonical follow the crawl's reasons, as the Issues checks read them
for (const page of live) {
  const outline = outlineOf(page);
  assert.equal(outline.robots.startsWith('noindex'), page.reason === 'noindex', `${page.path}: robots follows the noindex reason`);
  assert.equal(!outline.canonical.self, page.reason === 'canonical', `${page.path}: canonical follows the canonical reason`);
  assert.ok(!(outline.description.duplicate && outline.description.text === null), `${page.path}: no duplicate of a missing description`);
}
assert.ok(outlines.some((outline) => outline.robots.startsWith('noindex')), 'a noindex page');
assert.ok(outlines.some((outline) => !outline.canonical.self), 'a page whose canonical is elsewhere');

// A page with no content gives a reason, not an outline
const gone = pages.find((page) => page.status === 404);
assert.deepEqual(outlineOf(gone), { readable: false, why: 'error', status: 404 });
const moved = pages.find((page) => page.status === 301);
assert.equal(outlineOf(moved).why, 'redirect');

console.log(`outline-data: ${live.length} pages read, all checks passed`);
