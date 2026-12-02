import { describe, expect, it } from 'vitest';

import type { PathRow } from './click-paths';
import { edgeCurve, layoutPaths, neighboursOf, NODE_HEIGHT, NODE_WIDTH, pathKey } from './path-layout';

const ROWS: PathRow[] = [
  { step: 0, ids: ['h'], picked: 'h', more: 0 },
  { step: 1, ids: ['a', 'b'], picked: 'a', more: 0 },
  { step: 2, ids: ['c'], picked: null, more: 0 },
];

describe('layoutPaths', () => {
  it('centres each row on the axis and stacks the rows going down', () => {
    const layout = layoutPaths(ROWS, 'down');
    const home = layout.boxes.get(pathKey(0, 'h'));
    const a = layout.boxes.get(pathKey(1, 'a'));
    const b = layout.boxes.get(pathKey(1, 'b'));
    expect(home?.left).toBe(-NODE_WIDTH / 2);
    expect((a?.left ?? 0) + NODE_WIDTH / 2 + (b?.left ?? 0) + NODE_WIDTH / 2).toBe(0);
    expect(a?.top).toBe(b?.top);
    expect(a?.top).toBeGreaterThan((home?.top ?? 0) + NODE_HEIGHT);
  });

  it('puts the rows in columns going across', () => {
    const layout = layoutPaths(ROWS, 'across');
    const a = layout.boxes.get(pathKey(1, 'a'));
    const b = layout.boxes.get(pathKey(1, 'b'));
    expect(a?.left).toBe(b?.left);
    expect(a?.top).not.toBe(b?.top);
  });

  it('joins the chosen page of a row to each page of the next and marks the chosen one', () => {
    const edges = layoutPaths(ROWS, 'down').edges;
    expect(edges.map((edge) => [edge.from, edge.to, edge.chosen])).toEqual([
      ['0:h', '1:a', true],
      ['0:h', '1:b', false],
      ['1:a', '2:c', false],
    ]);
  });

  it('holds every card and label inside the content box', () => {
    const { boxes, labels, content } = layoutPaths(ROWS, 'down');
    for (const box of boxes.values()) {
      expect(box.left).toBeGreaterThanOrEqual(content.left);
      expect(box.top + box.height).toBeLessThanOrEqual(content.top + content.height);
    }
    for (const label of labels) expect(label.left).toBeGreaterThanOrEqual(content.left);
  });

  it('leaves room for the "more" tile of a long row', () => {
    const wide = layoutPaths([{ step: 0, ids: ['h'], picked: 'h', more: 3 }], 'down');
    expect(wide.content.width).toBeGreaterThan(NODE_WIDTH * 2);
  });
});

describe('edgeCurve and neighboursOf', () => {
  it('leaves the bottom of a card and enters the top of the next going down', () => {
    const layout = layoutPaths(ROWS, 'down');
    const from = layout.boxes.get('0:h');
    const to = layout.boxes.get('1:a');
    if (from === undefined || to === undefined) throw new Error('boxes missing');
    const curve = edgeCurve(from, to, 'down');
    expect(curve.d.startsWith(`M${String(from.left + from.width / 2)},${String(from.top + from.height)}`)).toBe(true);
    expect(curve.end).toEqual({ x: to.left + to.width / 2, y: to.top });
  });

  it('lists what a card is joined to', () => {
    const near = neighboursOf(layoutPaths(ROWS, 'down').edges, '1:a');
    expect([...near.keys].sort()).toEqual(['0:h', '1:a', '2:c']);
    expect(near.edges.size).toBe(2);
  });
});
