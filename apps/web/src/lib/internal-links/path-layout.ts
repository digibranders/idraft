import type { PathRow } from './click-paths';
import type { Box } from './journey-geometry';

/** The Click paths canvas stands the rows top to bottom (down) or left to right (across). */
export type PathDirection = 'down' | 'across';

export const NODE_WIDTH = 176;
export const NODE_HEIGHT = 52;
const GAP_IN_ROW = 16;
const GAP_BETWEEN_ROWS = 96;
/** Room for the row names: left of a row going down, above a column going across. */
export const LABEL_ROOM = 96;

export const pathKey = (step: number, id: string): string => `${String(step)}:${id}`;

/** The id the "+N more" tile of a row has in `boxes`; no page has it. */
export const MORE_ID = '+more';

export interface PathEdge {
  key: string;
  from: string;
  to: string;
  /** On the chain of pages clicked. */
  chosen: boolean;
}

export interface PathLabel {
  step: number;
  left: number;
  top: number;
}

export interface PathLayout {
  /** Where each page stands, by `pathKey`, before any card was moved. */
  boxes: Map<string, Box>;
  edges: PathEdge[];
  labels: PathLabel[];
  content: Box;
}

/** Pure: where every page of the ladder stands. Rows are centred on the axis, the start page at the origin. */
export function layoutPaths(rows: readonly PathRow[], direction: PathDirection): PathLayout {
  const boxes = new Map<string, Box>();
  const labels: PathLabel[] = [];
  const widest = Math.max(1, ...rows.map((row) => row.ids.length + (row.more > 0 ? 1 : 0)));
  const along = direction === 'down' ? NODE_WIDTH + GAP_IN_ROW : NODE_HEIGHT + GAP_IN_ROW;
  const across = direction === 'down' ? NODE_HEIGHT + GAP_BETWEEN_ROWS : NODE_WIDTH + GAP_BETWEEN_ROWS;
  for (const row of rows) {
    const count = row.ids.length + (row.more > 0 ? 1 : 0);
    const start = -((count * along - GAP_IN_ROW) / 2);
    const slots = row.more > 0 ? [...row.ids, MORE_ID] : row.ids;
    slots.forEach((id, at) => {
      const spot = start + at * along;
      boxes.set(
        pathKey(row.step, id),
        direction === 'down'
          ? { left: spot, top: row.step * across, width: NODE_WIDTH, height: NODE_HEIGHT }
          : { left: row.step * across, top: spot, width: NODE_WIDTH, height: NODE_HEIGHT },
      );
    });
    labels.push(
      direction === 'down'
        ? { step: row.step, left: -((widest * along - GAP_IN_ROW) / 2) - LABEL_ROOM, top: row.step * across + 16 }
        : { step: row.step, left: row.step * across, top: -((widest * along - GAP_IN_ROW) / 2) - 36 },
    );
  }
  const edges: PathEdge[] = [];
  rows.forEach((row, at) => {
    const below = rows[at + 1];
    if (below === undefined || row.picked === null) return;
    for (const id of below.ids) {
      edges.push({
        key: `${pathKey(row.step, row.picked)}>${id}`,
        from: pathKey(row.step, row.picked),
        to: pathKey(below.step, id),
        chosen: id === below.picked,
      });
    }
  });
  const all = [...boxes.values()];
  const left = Math.min(0, ...all.map((box) => box.left), ...labels.map((label) => label.left));
  const top = Math.min(0, ...all.map((box) => box.top), ...labels.map((label) => label.top));
  const right = Math.max(...all.map((box) => box.left + box.width), 0);
  const bottom = Math.max(...all.map((box) => box.top + box.height), 0);
  return { boxes, edges, labels, content: { left, top, width: right - left, height: bottom - top } };
}

export interface Point {
  x: number;
  y: number;
}

/** A curve from the edge of one card to the edge of the next, leaving and entering along the direction of the ladder. */
export function edgeCurve(from: Box, to: Box, direction: PathDirection): { d: string; end: Point; tilt: number } {
  const down = direction === 'down';
  const a: Point = down
    ? { x: from.left + from.width / 2, y: from.top + from.height }
    : { x: from.left + from.width, y: from.top + from.height / 2 };
  const b: Point = down ? { x: to.left + to.width / 2, y: to.top } : { x: to.left, y: to.top + to.height / 2 };
  const mid = down ? (a.y + b.y) / 2 : (a.x + b.x) / 2;
  const d = down
    ? `M${String(a.x)},${String(a.y)} C${String(a.x)},${String(mid)} ${String(b.x)},${String(mid)} ${String(b.x)},${String(b.y)}`
    : `M${String(a.x)},${String(a.y)} C${String(mid)},${String(a.y)} ${String(mid)},${String(b.y)} ${String(b.x)},${String(b.y)}`;
  return { d, end: b, tilt: down ? 90 : 0 };
}

/** The pages a card leads to and is reached from on the ladder, for the hover trace. */
export function neighboursOf(edges: readonly PathEdge[], key: string): { keys: Set<string>; edges: Set<string> } {
  const keys = new Set<string>([key]);
  const lit = new Set<string>();
  for (const edge of edges) {
    if (edge.from !== key && edge.to !== key) continue;
    lit.add(edge.key);
    keys.add(edge.from);
    keys.add(edge.to);
  }
  return { keys, edges: lit };
}
