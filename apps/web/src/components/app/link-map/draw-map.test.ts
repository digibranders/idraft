import { describe, expect, it } from 'vitest';

import { drawMap, type DrawState, type MapChip, type MapGroup, type MapPoint, type MapRibbon } from './draw-map';

interface Call {
  op: string;
  args: unknown[];
  fillStyle: unknown;
  strokeStyle: unknown;
  globalAlpha: number;
  dash: number[];
  composite: unknown;
  shadowBlur: unknown;
}

/** A recording stand-in for a 2D context: every drawing call with the style it was made under. */
function fakeContext(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const style: Record<string, unknown> = {
    fillStyle: '',
    strokeStyle: '',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    shadowBlur: 0,
  };
  let dash: number[] = [];
  const record =
    (op: string) =>
    (...args: unknown[]): void => {
      calls.push({
        op,
        args,
        fillStyle: style.fillStyle,
        strokeStyle: style.strokeStyle,
        globalAlpha: style.globalAlpha as number,
        dash,
        composite: style.globalCompositeOperation,
        shadowBlur: style.shadowBlur,
      });
    };
  const target: Record<string, unknown> = {
    setLineDash: (value: number[]): void => {
      dash = value;
    },
    measureText: (words: string): { width: number } => ({ width: words.length * 6 }),
  };
  for (const op of [
    'setTransform',
    'fillRect',
    'beginPath',
    'moveTo',
    'lineTo',
    'bezierCurveTo',
    'quadraticCurveTo',
    'save',
    'restore',
    'arc',
    'stroke',
    'fill',
    'strokeText',
    'fillText',
    'roundRect',
  ]) {
    target[op] = record(op);
  }
  const ctx = new Proxy(target, {
    get: (object, key: string) => (key in style ? style[key] : object[key]),
    set: (object, key: string, value: unknown) => {
      if (key in style || !(key in object)) style[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

const group: MapGroup = {
  key: 'g',
  x: 0,
  y: 0,
  radius: 60,
  ids: ['a', 'b', 'c', 'd'],
  label: 'Group',
  size: 12,
  box: null,
  rings: [{ radius: 66, take: 4 }],
  token: 'chart-1',
  colour: 'hub',
};

const point = (id: string, x: number, y: number, degree: number, extra: Partial<MapPoint> = {}): MapPoint => ({
  id,
  name: `name-${id}`,
  group,
  degree,
  hx: x,
  hy: y,
  x,
  y,
  vx: 0,
  vy: 0,
  tx: x,
  ty: y,
  alpha: 1,
  goal: 1,
  size: 4,
  phase: 0,
  style: { token: 'chart-1' },
  colour: `fill-${id}`,
  outline: null,
  sx: 0,
  sy: 0,
  r: 0,
  near: 0,
  width: 0,
  ...extra,
});

function stateOf(overrides: Partial<DrawState> = {}): DrawState {
  const a = point('a', -40, 0, 2);
  const b = point('b', 40, 0, 2);
  const c = point('c', 0, 40, 2);
  const d = point('d', 0, -40, 0);
  const points = [a, b, c, d];
  return {
    width: 400,
    height: 300,
    ratio: 1,
    view: { k: 1, x: 0, y: 0 },
    points,
    byId: new Map(points.map((item) => [item.id, item])),
    lines: [
      { a, b },
      { a: c, b: a },
    ],
    groups: [group],
    ribbons: [],
    chips: [],
    glowing: new Set(),
    night: false,
    allLinks: true,
    ribbonWords: () => [],
    linked: new Map([
      [a, new Set([b, c])],
      [b, new Set([a])],
      [c, new Set([a])],
      [d, new Set()],
    ]),
    selected: null,
    fan: false,
    named: new Set(),
    route: null,
    added: new Set(),
    lost: [],
    rings: new Set(),
    cursor: null,
    searching: false,
    spokes: false,
    reducedMotion: true,
    hover: null,
    pointer: null,
    pressing: false,
    held: null,
    now: 0,
    colour: (token) => `token-${token}`,
    fontFamily: 'mono',
    ...overrides,
  };
}

describe('drawMap at rest', () => {
  it('draws no page link until asked for, and the links of a page in hand all the same', () => {
    const quiet = (state: DrawState): number => {
      const { ctx, calls } = fakeContext();
      drawMap(ctx, state);
      return calls.filter((call) => call.op === 'lineTo').length;
    };
    expect(quiet(stateOf({ allLinks: false }))).toBe(0);
    expect(quiet(stateOf({ allLinks: true }))).toBe(2);
    const base = stateOf({ allLinks: false, selected: 'a' });
    const { ctx, calls } = fakeContext();
    drawMap(ctx, base);
    expect(calls.filter((call) => call.op === 'quadraticCurveTo')).toHaveLength(2);
  });

  it('draws a ribbon between two hubs as wide as its links say, and a box over the one pointed at', () => {
    const other: MapGroup = { ...group, key: 'h', x: 300, label: 'Other', colour: 'hub-h' };
    const ribbon: MapRibbon = { a: group, b: other, n: 9, ab: 6, ba: 3, geom: null, width: 0 };
    const { ctx, calls } = fakeContext();
    const state = stateOf({
      allLinks: false,
      groups: [group, other],
      ribbons: [ribbon],
      hover: { ribbon },
      pointer: [100, 100],
      ribbonWords: () => ['Group and Other: 9 links', 'Group to Other: 6', 'Other to Group: 3'],
    });
    drawMap(ctx, state);

    expect(ribbon.width).toBeGreaterThan(6);
    expect(ribbon.geom).not.toBeNull();
    expect(calls.filter((call) => call.op === 'quadraticCurveTo')).toHaveLength(1);
    const words = calls.filter((call) => call.op === 'fillText').map((call) => call.args[0]);
    expect(words).toEqual(
      expect.arrayContaining(['Group and Other: 9 links', 'Group to Other: 6', 'Other to Group: 3']),
    );
  });

  it('draws the ribbons additively and glowing on a night canvas, and plainly by day', () => {
    const other: MapGroup = { ...group, key: 'h', x: 300 };
    const ribbon: MapRibbon = { a: group, b: other, n: 2, ab: 1, ba: 1, geom: null, width: 0 };
    const night = fakeContext();
    drawMap(night.ctx, stateOf({ night: true, allLinks: false, groups: [group, other], ribbons: [ribbon] }));
    const nightRibbon = night.calls.find((call) => call.op === 'quadraticCurveTo');
    expect(nightRibbon?.composite).toBe('lighter');
    expect(nightRibbon?.shadowBlur).toBeGreaterThan(0);
    const day = fakeContext();
    drawMap(day.ctx, stateOf({ night: false, allLinks: false, groups: [group, other], ribbons: [ribbon] }));
    const dayRibbon = day.calls.find((call) => call.op === 'quadraticCurveTo');
    expect(dayRibbon?.composite).toBe('source-over');
    expect(dayRibbon?.shadowBlur).toBe(0);
  });

  it('writes the group name above its cloud with its count, a glowing dot in the middle and no pill', () => {
    const { ctx, calls } = fakeContext();
    drawMap(ctx, stateOf({ night: true }));
    const words = calls.filter((call) => call.op === 'fillText').map((call) => call.args[0]);
    expect(words).toContain('Group');
    expect(words).toContain('4');
    const hub = calls.find((call) => call.op === 'fill' && call.fillStyle === 'hub');
    expect(hub?.shadowBlur).toBeGreaterThan(0);
    expect(calls.some((call) => call.op === 'roundRect')).toBe(false);
  });

  it('puts a plate in the canvas colour under the names at rest and keeps dots in a fan to 11 pixels', () => {
    const base = stateOf();
    const [a, b] = base.points;
    if (a === undefined || b === undefined) throw new Error('fixture');
    a.size = 30;
    const rest = fakeContext();
    drawMap(rest.ctx, { ...base, named: new Set([b]) });
    expect(rest.calls.find((call) => call.op === 'fill' && call.fillStyle === 'token-background')).toBeDefined();

    const fan = fakeContext();
    drawMap(fan.ctx, { ...base, selected: 'b', fan: true });
    expect(a.r).toBeLessThanOrEqual(11);
  });

  it('writes the chip under a column of a fan', () => {
    const { ctx, calls } = fakeContext();
    const chip: MapChip = {
      side: 'left',
      count: 5,
      x: 0,
      y: 0,
      world: [0, 80],
      label: '+5 less linked: open the list',
      box: null,
    };
    drawMap(ctx, stateOf({ selected: 'a', fan: true, chips: [chip] }));
    expect(calls.some((call) => call.op === 'fillText' && call.args[0] === '+5 less linked: open the list')).toBe(true);
    expect(chip.box).not.toBeNull();
  });

  it('draws the chip as a bordered pill that is big enough to press, not as faint text', () => {
    const { ctx, calls } = fakeContext();
    const chip: MapChip = {
      side: 'right',
      count: 8,
      x: 0,
      y: 0,
      world: [0, 80],
      label: '+8 less linked: open the list',
      box: null,
    };
    drawMap(ctx, stateOf({ selected: 'a', fan: true, chips: [chip] }));
    const pill = calls.findIndex((call) => call.op === 'roundRect' && Number(call.args[3]) >= 24);
    const text = calls.findIndex((call) => call.op === 'fillText' && call.args[0] === chip.label);
    // The pill is drawn first and the words stand on it
    expect(pill).toBeGreaterThanOrEqual(0);
    expect(text).toBeGreaterThan(pill);
    expect(calls.slice(pill, text).some((call) => call.op === 'stroke')).toBe(true);
    const [left, top, right, bottom] = chip.box ?? [0, 0, 0, 0];
    expect(bottom - top).toBeGreaterThanOrEqual(24);
    expect(right - left).toBeGreaterThan(100);
  });
});

describe('drawMap', () => {
  it('fills the background first, with the background token', () => {
    const { ctx, calls } = fakeContext();
    drawMap(ctx, stateOf());

    expect(calls[0]?.op).toBe('setTransform');
    expect(calls[1]).toMatchObject({ op: 'fillRect', fillStyle: 'token-background' });
  });

  it('strokes a page with no link and fills a linked one', () => {
    const { ctx, calls } = fakeContext();
    drawMap(ctx, stateOf());

    const arcs = calls.filter((call) => call.op === 'arc');
    // Four pages and the dot in the middle of the group
    expect(arcs).toHaveLength(5);
    const fillIndex = calls.findIndex((call) => call.op === 'fill' && call.fillStyle === 'fill-a');
    expect(fillIndex).toBeGreaterThan(-1);
    // d is hollow: its colour is only ever a stroke
    expect(calls.some((call) => call.fillStyle === 'fill-d')).toBe(false);
    expect(calls.some((call) => call.op === 'stroke' && call.strokeStyle === 'fill-d')).toBe(true);
  });

  it('draws the links of the active page after the quiet ones, in dotted green and solid blue', () => {
    const { ctx, calls } = fakeContext();
    const base = stateOf({ selected: 'a' });
    const [, b, c] = base.points;
    const state = b === undefined || c === undefined ? base : { ...base, lines: [...base.lines, { a: b, b: c }] };
    drawMap(ctx, state);

    const strokes = calls.filter((call) => call.op === 'stroke' && String(call.strokeStyle).startsWith('token-chart'));
    const inward = strokes.find((call) => call.strokeStyle === 'token-chart-positive');
    const outward = strokes.find(
      (call) => call.strokeStyle === 'token-chart-1' && call.dash.length === 0 && call.globalAlpha > 0.5,
    );
    expect(inward?.dash).toEqual([1, 5]);
    expect(outward).toBeDefined();
    const firstQuiet = calls.findIndex((call) => call.op === 'stroke' && call.globalAlpha < 0.1);
    const firstLit = calls.findIndex((call) => call === inward);
    expect(firstQuiet).toBeGreaterThan(-1);
    expect(firstQuiet).toBeLessThan(firstLit);
  });

  it('batches quiet links of one opacity into one path', () => {
    const { ctx, calls } = fakeContext();
    drawMap(ctx, stateOf());

    expect(calls.filter((call) => call.op === 'stroke' && call.globalAlpha === 0.13)).toHaveLength(1);
    expect(calls.filter((call) => call.op === 'moveTo')).toHaveLength(2);
  });

  it('curves a link between two groups and keeps a link inside a group straight', () => {
    const other: MapGroup = { ...group, key: 'h', x: 300, label: 'Other' };
    const base = stateOf();
    const [a, b] = base.points;
    if (a === undefined || b === undefined) throw new Error('fixture');
    const apart = { ...b, group: other };
    const { ctx, calls } = fakeContext();
    drawMap(ctx, {
      ...base,
      lines: [
        { a, b },
        { a, b: apart },
      ],
      groups: [group, other],
    });
    expect(calls.filter((call) => call.op === 'bezierCurveTo')).toHaveLength(1);
    expect(calls.filter((call) => call.op === 'lineTo' && call.globalAlpha < 0.2)).toHaveLength(1);
  });

  it('draws a lost link dashed and a page added since the last crawl with a ring, only when given', () => {
    const base = stateOf();
    const [a, b] = base.points;
    if (a === undefined || b === undefined) throw new Error('fixture');
    const plain = fakeContext();
    drawMap(plain.ctx, base);
    expect(plain.calls.some((call) => call.strokeStyle === 'token-chart-negative')).toBe(false);

    const { ctx, calls } = fakeContext();
    drawMap(ctx, { ...base, lost: [{ a, b }], added: new Set([a]) });
    const lost = calls.find((call) => call.op === 'stroke' && call.strokeStyle === 'token-chart-negative');
    expect(lost?.dash.length).toBeGreaterThan(0);
    expect(lost?.globalAlpha).toBeLessThan(0.6);
    expect(calls.some((call) => call.op === 'stroke' && call.strokeStyle === 'token-chart-positive')).toBe(true);
  });

  it('draws the route of a path over the quiet links in the primary colour and rings its pages', () => {
    const base = stateOf();
    const [a, b, c] = base.points;
    if (a === undefined || b === undefined || c === undefined) throw new Error('fixture');
    const { ctx, calls } = fakeContext();
    drawMap(ctx, { ...base, route: [a, c, b] });
    const route = calls.filter((call) => call.op === 'stroke' && call.strokeStyle === 'token-primary');
    expect(route.length).toBeGreaterThanOrEqual(3);
    expect(calls.filter((call) => call.op === 'lineTo' && call.strokeStyle === 'token-primary')).toHaveLength(2);
  });

  it('never writes a name over another name', () => {
    const base = stateOf();
    const [a, b] = base.points;
    if (a === undefined || b === undefined) throw new Error('fixture');
    b.x = a.x + 2;
    b.y = a.y;
    const { ctx, calls } = fakeContext();
    drawMap(ctx, { ...base, named: new Set([a, b]) });
    expect(calls.filter((call) => call.op === 'fillText' && String(call.args[0]).startsWith('name-'))).toHaveLength(1);
  });

  it('draws a dimmed page at its alpha', () => {
    const { ctx, calls } = fakeContext();
    const state = stateOf();
    const dim = state.points[1];
    if (dim !== undefined) dim.alpha = 0.14;
    drawMap(ctx, state);

    const fill = calls.find((call) => call.op === 'fill' && call.fillStyle === 'fill-b');
    expect(fill?.globalAlpha).toBeCloseTo(0.14);
  });

  it('draws group lines only when asked and only without a focused page', () => {
    const dashed = (state: DrawState): number => {
      const { ctx, calls } = fakeContext();
      drawMap(ctx, state);
      return calls.filter((call) => call.op === 'stroke' && call.dash.length === 2 && call.dash[0] === 3).length;
    };

    expect(dashed(stateOf())).toBe(0);
    expect(dashed(stateOf({ spokes: true }))).toBe(1);
    expect(dashed(stateOf({ spokes: true, selected: 'a', fan: true }))).toBe(0);
  });

  it('writes only the names the state gives, and the plate of the active page', () => {
    const { ctx, calls } = fakeContext();
    const state = stateOf({ named: new Set() });
    drawMap(ctx, state);
    expect(calls.some((call) => call.op === 'fillText' && String(call.args[0]).startsWith('name-'))).toBe(false);

    const second = fakeContext();
    const named = stateOf();
    const first = named.points[0];
    const third = named.points[2];
    drawMap(second.ctx, { ...named, named: new Set(third === undefined ? [] : [third]), selected: first?.id ?? null });
    const written = second.calls.filter((call) => call.op === 'fillText').map((call) => call.args[0]);
    expect(written).toContain('name-c');
    // The plate: a filled rounded box in the primary token, then the name of the active page
    expect(second.calls.some((call) => call.op === 'roundRect')).toBe(true);
    expect(second.calls.find((call) => call.op === 'fill' && call.fillStyle === 'token-primary')).toBeDefined();
    expect(written).toContain('name-a');
  });

  it('skips a link whose two ends are off the same side of the canvas', () => {
    const { ctx, calls } = fakeContext();
    const state = stateOf({ view: { k: 1, x: 1000, y: 0 } });
    drawMap(ctx, state);

    expect(calls.filter((call) => call.op === 'moveTo')).toHaveLength(0);
  });
});
