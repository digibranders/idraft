/* global console */
/**
 * Self-check of the Link map trial's layout and motion on the real crawl.
 * Run: node design-preview/il-map-trial-layout.check.mjs
 */
import assert from 'node:assert/strict';
import { REAL } from './il-data-real.js';
import { buildGraph } from './il-map-layout.js';
import { clusterLayout, columnLayout, HUB_ROOM, stepMotion } from './il-map-trial-layout.js';

const links = REAL.links.map(([from, to, , placement]) => ({ from, to, placement }));
const graph = buildGraph({ pages: REAL.pages, links, host: REAL.host });
const pathOf = new Map(REAL.pages.map((page) => [page.id, page.path]));
const groupOf = (id) => pathOf.get(id).split('/').filter(Boolean)[0] ?? 'home';

// Every page has a home of its own inside its group, and the picture is the same on every run
const first = clusterLayout(graph.nodes, groupOf);
const second = clusterLayout(graph.nodes, groupOf);
assert.equal(first.homes.size, graph.nodes.length);
assert.ok([...first.homes.values()].every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)));
assert.equal(new Set([...first.homes.values()].map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`)).size, graph.nodes.length);
assert.deepEqual([...first.homes], [...second.homes]);
assert.equal(first.groups.reduce((sum, group) => sum + group.ids.length, 0), graph.nodes.length);
first.groups.forEach((group) => {
  group.ids.forEach((id) => {
    const [x, y] = first.homes.get(id);
    assert.ok(Math.hypot(x - group.x, y - group.y) <= group.radius, `${id} lies outside its group`);
    assert.equal(groupOf(id), group.key);
  });
});
// No two groups overlap, so a group reads as one cloud
first.groups.forEach((a, i) => {
  first.groups.slice(i + 1).forEach((b) => {
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.radius + b.radius, `${a.key} overlaps ${b.key}`);
  });
});
// The page with the most links of a group stands on the innermost ring, next to its hub
const big = first.groups[0];
const degree = new Map(graph.nodes.map((node) => [node.id, node.in + node.out]));
const top = [...big.ids].sort((a, b) => degree.get(b) - degree.get(a))[0];
assert.ok(Math.abs(Math.hypot(first.homes.get(top)[0] - big.x, first.homes.get(top)[1] - big.y) - HUB_ROOM) < 1e-6);
// No page stands in the room kept for the hub
assert.ok([...first.homes.entries()].every(([id, [x, y]]) => { const group = first.groups.find((g) => g.ids.includes(id)); return Math.hypot(x - group.x, y - group.y) >= HUB_ROOM - 1e-6; }));
// One page, and no page
assert.equal(clusterLayout([{ id: 'only', in: 0, out: 0 }], () => 'g').homes.size, 1);
assert.equal(clusterLayout([], () => 'g').groups.length, 0);

// Columns: the page in the middle, pages that link to it on the left, pages it links to on the right, most linked first
const rank = (id) => ({ a: 5, b: 9, both: 1, c: 2, d: 8, e: 3 })[id] ?? 0;
const { spots: focus, chips } = columnLayout('me', ['a', 'b', 'both'], ['c', 'both', 'd', 'e'], { x: 100, y: 50, gap: 200, limit: 12, rank });
assert.deepEqual(focus.get('me'), [100, 50]);
['a', 'b'].forEach((id) => assert.ok(focus.get(id)[0] < 100, `${id} belongs on the left`));
['c', 'd', 'e', 'both'].forEach((id) => assert.ok(focus.get(id)[0] > 100, `${id} belongs on the right`));
assert.equal(focus.size, 7);
assert.equal(chips.length, 0);
assert.equal(new Set([...focus.values()].map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)).size, 7);
// Most linked first: higher on the page
assert.ok(focus.get('b')[1] < focus.get('a')[1], 'b matters more than a, so it stands higher');
assert.ok(focus.get('d')[1] < focus.get('e')[1] && focus.get('e')[1] < focus.get('c')[1]);
// Rows of a column never share a row, so names never overlap
const rows = [...focus.entries()].filter(([id]) => ['a', 'b'].includes(id)).map(([, [, y]]) => y).sort((m, n) => m - n);
assert.ok(rows[1] - rows[0] >= 28);
// Many neighbours: only the limit shows, a chip counts the rest, and every shown page has a place of its own
const many = columnLayout('me', Array.from({ length: 91 }, (_, i) => `s${i}`), Array.from({ length: 18 }, (_, i) => `t${i}`), { x: 0, y: 0, gap: 200, limit: 12, rank: () => 0 });
assert.equal(many.spots.size, 1 + 12 + 12);
assert.deepEqual(many.chips.map((chip) => [chip.side, chip.count]), [['left', 79], ['right', 6]]);
assert.equal(new Set([...many.spots.values()].map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)).size, 25);
// No neighbours at all, and a limit of zero, still give the selected page a place
assert.equal(columnLayout('me', [], [], { x: 1, y: 2, gap: 100, limit: 12, rank }).spots.size, 1);
assert.equal(columnLayout('me', ['a'], [], { x: 1, y: 2, gap: 100, limit: 0, rank }).spots.size, 2);

// Motion: a page pulled away comes back to its target and stops; a held page is left alone
const point = (x, y, tx, ty) => ({ x, y, vx: 0, vy: 0, tx, ty });
const free = point(120, -80, 0, 0);
const held = point(40, 40, 0, 0);
let energy = Infinity;
for (let frame = 0; frame < 240; frame += 1) energy = stepMotion([free, held], 1 / 60, { held });
assert.ok(Math.hypot(free.x, free.y) < 0.5, 'a released page returns to its target');
assert.ok(energy < 0.01, 'the motion comes to rest');
assert.deepEqual([held.x, held.y], [40, 40]);
// The pointer pushes a resting page aside, and never further than its reach
const pushed = point(5, 0, 0, 0);
for (let frame = 0; frame < 120; frame += 1) stepMotion([pushed], 1 / 60, { pointer: { x: 0, y: 0, radius: 60 } });
assert.ok(pushed.x > 5 && pushed.x < 60, 'the pointer moves a page aside, within its reach');
// The page pointed at is not pushed, so it can be clicked, but it still travels to its target
const calm = point(5, 0, 0, 0);
for (let frame = 0; frame < 240; frame += 1) stepMotion([calm], 1 / 60, { pointer: { x: 0, y: 0, radius: 60 }, calm });
assert.ok(Math.abs(calm.x) < 0.5, 'the page pointed at comes to its target');
// A page that stands still but short of its target is not at rest
assert.ok(stepMotion([point(10, 0, 0, 0)], 1 / 60, {}) > 100);
// A long pause between frames (a hidden tab) does not throw the pages off
const paused = point(300, 0, 0, 0);
stepMotion([paused], 5, {});
assert.ok(Math.abs(paused.x) <= 300);

console.log('Link map trial check passed:', { pages: first.homes.size, groups: first.groups.length });
