import { exportRatio, savePng } from '@/components/app/link-map/save-image';
import { readColorToken } from '@/lib/design/read-tokens';
import type { Box } from '@/lib/internal-links/journey-geometry';
import type { MapColour } from '@/lib/internal-links/map-graph';
import { edgeCurve, type PathDirection, type PathEdge, type PathLabel } from '@/lib/internal-links/path-layout';

/** Room around the ladder, in world pixels. */
const MARGIN = 48;
const CARD_RADIUS = 6;
const LABEL_WIDTH = 80;

export interface PathImageCard {
  box: Box;
  name: string;
  path: string;
  linksIn: number;
  /** On the path that was clicked. */
  picked: boolean;
  colour: MapColour;
}

export interface PathImageMore {
  box: Box;
  text: string;
}

export interface PathImageInput {
  cards: readonly PathImageCard[];
  mores: readonly PathImageMore[];
  edges: readonly { edge: PathEdge; from: Box; to: Box }[];
  labels: readonly { label: PathLabel; text: string }[];
  direction: PathDirection;
}

/** The design token a dot of the map is filled with, as the stage's swatch paints it. */
function dotColour(colour: MapColour): string {
  switch (colour.kind) {
    case 'palette':
      return readColorToken(`--chart-${String(colour.index + 1)}`);
    case 'other':
      return readColorToken('--chart-other');
    case 'named':
      return readColorToken(`--${colour.name}`);
    case 'hollow':
      return readColorToken('--surface');
  }
}

/** `text` cut with an ellipsis to fit `room` pixels in the font the context has. */
function fitted(context: CanvasRenderingContext2D, text: string, room: number): string {
  if (context.measureText(text).width <= room) return text;
  let end = text.length;
  while (end > 1 && context.measureText(`${text.slice(0, end)}…`).width > room) end -= 1;
  return `${text.slice(0, end)}…`;
}

function roundedBox(context: CanvasRenderingContext2D, box: Box): void {
  context.beginPath();
  context.roundRect(box.left, box.top, box.width, box.height, CARD_RADIUS);
}

function arrowHead(context: CanvasRenderingContext2D, at: { x: number; y: number }, tilt: number): void {
  context.save();
  context.translate(at.x, at.y);
  context.rotate((tilt * Math.PI) / 180);
  context.beginPath();
  context.moveTo(0, 0);
  context.lineTo(-8, -4);
  context.lineTo(-8, 4);
  context.closePath();
  context.fill();
  context.restore();
}

/**
 * The whole ladder as one PNG: every row, card and link at the place it stands now, on the ground of the theme the
 * app is in. Sized by the ladder, not by the screen, and drawn at up to four times (see `exportRatio`). Returns false
 * where the browser has no canvas to draw on.
 */
export function savePathsImage(input: PathImageInput, fileName: string): boolean {
  const boxes = [...input.cards.map((card) => card.box), ...input.mores.map((more) => more.box)];
  if (boxes.length === 0) return false;
  const lefts = [...boxes.map((box) => box.left), ...input.labels.map(({ label }) => label.left)];
  const tops = [...boxes.map((box) => box.top), ...input.labels.map(({ label }) => label.top)];
  const left = Math.min(...lefts) - MARGIN;
  const top = Math.min(...tops) - MARGIN;
  const right = Math.max(...boxes.map((box) => box.left + box.width)) + MARGIN;
  const bottom = Math.max(...boxes.map((box) => box.top + box.height)) + MARGIN;
  const width = right - left;
  const height = bottom - top;
  const scale = exportRatio(width, height, 1);

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (context === null) return false;

  const read = (name: string): string => readColorToken(name);
  const family = getComputedStyle(document.body).fontFamily;
  context.scale(scale, scale);
  context.fillStyle = read('--surface-subtle');
  context.fillRect(0, 0, width, height);
  context.translate(-left, -top);

  context.lineCap = 'round';
  for (const { edge, from, to } of input.edges) {
    const curve = edgeCurve(from, to, input.direction);
    context.strokeStyle = edge.chosen ? read('--info-text') : read('--border-strong');
    context.fillStyle = context.strokeStyle;
    context.globalAlpha = edge.chosen ? 1 : 0.7;
    context.lineWidth = edge.chosen ? 2.25 : 1.25;
    context.stroke(new Path2D(curve.d));
    arrowHead(context, curve.end, curve.tilt);
  }
  context.globalAlpha = 1;

  context.textBaseline = 'middle';
  for (const { label, text } of input.labels) {
    context.font = `500 12px ${family}`;
    context.fillStyle = read('--foreground-secondary');
    context.textAlign = input.direction === 'down' ? 'right' : 'left';
    context.fillText(text, input.direction === 'down' ? label.left + LABEL_WIDTH : label.left, label.top + 8);
  }

  for (const card of input.cards) {
    const { box } = card;
    roundedBox(context, box);
    context.fillStyle = read(card.picked ? '--info-subtle' : '--surface');
    context.fill();
    context.strokeStyle = read(card.picked ? '--info-border' : '--border');
    context.lineWidth = 1;
    context.stroke();

    const dot = box.left + 12 + 5;
    context.beginPath();
    context.arc(dot, box.top + box.height / 2, 5, 0, Math.PI * 2);
    context.fillStyle = dotColour(card.colour);
    context.fill();
    context.strokeStyle = read('--border-strong');
    context.stroke();

    const count = String(card.linksIn);
    context.textAlign = 'right';
    context.font = `500 12px ${family}`;
    context.fillStyle = read('--foreground-secondary');
    context.fillText(count, box.left + box.width - 12, box.top + box.height / 2);
    const countRoom = context.measureText(count).width + 8;

    const textLeft = box.left + 12 + 10 + 8;
    const room = box.width - (textLeft - box.left) - 12 - countRoom;
    context.textAlign = 'left';
    context.font = `500 12px ${family}`;
    context.fillStyle = read(card.picked ? '--info-text' : '--foreground');
    context.fillText(fitted(context, card.name, room), textLeft, box.top + box.height / 2 - 8);
    context.font = `400 11px ${family}`;
    context.fillStyle = read('--foreground-secondary');
    context.fillText(fitted(context, card.path, room), textLeft, box.top + box.height / 2 + 9);
  }

  for (const more of input.mores) {
    roundedBox(context, more.box);
    context.setLineDash([4, 3]);
    context.strokeStyle = read('--border');
    context.lineWidth = 1;
    context.stroke();
    context.setLineDash([]);
    context.textAlign = 'center';
    context.font = `500 12px ${family}`;
    context.fillStyle = read('--foreground-secondary');
    context.fillText(more.text, more.box.left + more.box.width / 2, more.box.top + more.box.height / 2);
  }

  savePng(canvas, fileName);
  return true;
}
