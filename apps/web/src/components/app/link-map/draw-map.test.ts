import { describe, expect, it } from 'vitest';

import { drawMap, type DrawState, type MapGroup, type MapPoint } from './draw-map';

interface Call {
  op: string;
  args: unknown[];
  fillStyle: unknown;
  strokeStyle: unknown;
  globalAlpha: number;
  dash: number[];
}

/** A recording stand-in for a 2D context: every drawing call with the style it was made under. */
function fakeContext(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const style: Record<string, unknown> = { fillStyle: '', strokeStyle: '', globalAlpha: 1 };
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
    expect(arcs).toHaveLength(4);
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
