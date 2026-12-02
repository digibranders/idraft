/* global console, performance */
/**
 * Self-check of the site graph's trees and places on the production graph.
 * Run: node design-preview/il-graph-layout.check.mjs
 */
import assert from 'node:assert/strict';
import { PROD_GRAPH } from './il-data-prod.js';
import { FOLDER, UNREACHED, crawlTree, createSim, sectionTree, seed, settle, tidyTree, visible } from './il-graph-layout.js';

const ids = PROD_GRAPH.nodes.map(([urlId, path]) => (path === '/' ? 'home' : `u${urlId}`));
const pages = PROD_GRAPH.nodes.map(([, path], index) => ({ id: ids[index], path, status: 200 }));
const links = PROD_GRAPH.edges.map(([from, to]) => ({ from: ids[from], to: ids[to] }));

// Crawl tree: every page is on it once, under a page one step nearer to home, and the first link wins
const crawl = crawlTree({ pages, links, home: 'home' });
assert.equal(crawl.parent.size, pages.length + (crawl.roots.includes(UNREACHED) ? 1 : 0));
assert.equal(crawl.depth.get('home'), 0);
crawl.parent.forEach((up, id) => {
  if (up !== null) assert.equal(crawl.depth.get(id), crawl.depth.get(up) + 1, `${id} is not one step below ${up}`);
});
const firstFromHome = links.find((link) => link.from === 'home').to;
assert.equal(crawl.parent.get(firstFromHome), 'home');
const linkedTo = new Set(links.map((link) => link.to));
const neverLinked = pages.find((page) => page.id !== 'home' && !linkedTo.has(page.id));
if (neverLinked) assert.equal(crawl.parent.get(neverLinked.id), UNREACHED);
assert.deepEqual([...crawlTree({ pages, links, home: 'home' }).parent], [...crawl.parent]);

// A redirect passes the crawl on to its target, and a nofollow link does not carry it
const small = crawlTree({
  pages: [{ id: 'home' }, { id: 'old', redirect: 'new' }, { id: 'new' }, { id: 'shy' }],
  links: [{ from: 'home', to: 'old' }, { from: 'home', to: 'shy', rel: 'nofollow' }],
  home: 'home',
});
assert.equal(small.parent.get('new'), 'old');
assert.equal(small.parent.get('shy'), UNREACHED);

// Section tree: every page once, a folder for every part of an address that is no page
const sections = sectionTree({ pages, home: 'home' });
pages.forEach((page) => assert.ok(sections.parent.has(page.id), `${page.path} is missing`));
assert.equal(sections.parent.size, pages.length + sections.folders.size);
sections.folders.forEach((path, id) => {
  assert.ok(id.startsWith(FOLDER));
  assert.ok(!pages.some((page) => page.path === path), `${path} is a page, not a folder`);
});
const deepPage = pages.find((page) => page.path.split('/').filter(Boolean).length === 2);
const upOfDeep = sections.parent.get(deepPage.id);
const upPath = sections.folders.get(upOfDeep) ?? pages.find((page) => page.id === upOfDeep).path;
assert.equal(upPath, `/${deepPage.path.split('/').filter(Boolean)[0]}`);

// In view: folding a page hides what hangs under it and counts it
const all = visible(crawl);
assert.equal(all.ids.length, crawl.parent.size);
const hub = [...crawl.children].sort((a, b) => b[1].length - a[1].length)[0][0];
const folded = visible(crawl, { collapsed: new Set([hub]) });
assert.equal(folded.ids.length + folded.hidden.get(hub), all.ids.length);
assert.equal(visible(crawl, { level: 1 }).ids.length, crawl.roots.length + crawl.roots.reduce((sum, root) => sum + crawl.children.get(root).length, 0));
assert.deepEqual(visible(crawl, { root: hub }).roots, [hub]);

// Places: finite, the same on every run, and no two dots on each other once settled
[2, 3].forEach((dims) => {
  const started = performance.now();
  const run = () => settle(createSim(all, seed(all, { dims }), { dims }));
  const sim = run();
  const took = performance.now() - started;
  assert.ok(sim.nodes.every((node) => [node.x, node.y, node.z].every(Number.isFinite)));
  assert.deepEqual(run().nodes.map((node) => [node.x, node.y, node.z]), sim.nodes.map((node) => [node.x, node.y, node.z]));
  let closest = Infinity;
  sim.nodes.forEach((a, i) => sim.nodes.slice(i + 1).forEach((b) => {
    closest = Math.min(closest, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
  }));
  assert.ok(closest > 6, `two dots are ${closest.toFixed(1)} apart in ${dims}D`);
  if (dims === 3) assert.ok(Math.max(...sim.nodes.map((node) => Math.abs(node.z))) > 40, 'the 3D diagram is flat');
  else assert.ok(sim.nodes.every((node) => node.z === 0));
  console.log(`${dims}D: ${sim.nodes.length} nodes settled in ${took.toFixed(0)} ms, closest pair ${closest.toFixed(1)}`);
});

// Tree graph: a row of its own for every leaf, a parent between its first and last child
const tidy = tidyTree(all);
const leafRows = all.ids.filter((id) => all.kids.get(id).length === 0).map((id) => tidy.spots.get(id)[1]);
assert.equal(new Set(leafRows).size, leafRows.length);
all.ids.forEach((id) => {
  const kids = all.kids.get(id);
  const [level, row] = tidy.spots.get(id);
  assert.equal(level, crawl.depth.get(id));
  if (kids.length > 0) assert.ok(row >= tidy.spots.get(kids[0])[1] && row <= tidy.spots.get(kids[kids.length - 1])[1]);
});

const histogram = {};
crawl.depth.forEach((steps, id) => {
  if (id !== UNREACHED && crawl.parent.get(id) !== UNREACHED) histogram[steps] = (histogram[steps] ?? 0) + 1;
});
console.log('crawl depth (editorial links only in this check):', histogram, 'folders:', sections.folders.size);
console.log('il-graph-layout: all checks passed');
