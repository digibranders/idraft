import { act, fireEvent, render, within } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MapFocus } from '@/lib/internal-links/map-focus';

import { LinkMapCanvas, type LinkMapCanvasHandle, type LinkMapCanvasProps } from './link-map-canvas';

const WIDTH = 800;
const HEIGHT = 600;
const NO_FOCUS: MapFocus = { selected: null, sources: new Set(), targets: new Set(), lit: null, searching: false };

const nodes = [
  { id: 'a', in: 2, out: 2 },
  { id: 'b', in: 1, out: 0 },
  { id: 'c', in: 1, out: 0 },
  { id: 'd', in: 0, out: 0 },
];
const edges = [
  { from: 'a', to: 'b' },
  { from: 'a', to: 'c' },
  { from: 'b', to: 'a' },
];
const styleOf = (): { token: string } => ({ token: 'chart-1' });
const clusterOf = (): { key: string; label: string } => ({ key: 'g', label: 'Group' });
const nameOf = (id: string): string => `name-${id}`;

/** A stand-in 2D context: every method is a spy, text is measured as six pixels a letter. */
function fakeContext(): CanvasRenderingContext2D {
  const methods = new Map<string, unknown>();
  return new Proxy({} as Record<string, unknown>, {
    get: (store, key: string) => {
      if (key in store) return store[key];
      if (key === 'measureText') return (words: string) => ({ width: words.length * 6 });
      if (key === 'getImageData') return () => ({ data: [10, 20, 30, 255] });
      if (!methods.has(key)) methods.set(key, vi.fn());
      return methods.get(key);
    },
    set: (store, key: string, value: unknown) => {
      store[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

let frames: FrameRequestCallback[] = [];
let clock = 0;
let context: CanvasRenderingContext2D;

/** Runs the queued animation frames once, `step` milliseconds apart; returns how many frames were queued after. */
function flush(rounds = 1, step = 16): number {
  for (let i = 0; i < rounds; i += 1) {
    const queued = frames;
    frames = [];
    clock += step;
    act(() => {
      for (const callback of queued) callback(clock);
    });
  }
  return frames.length;
}

function canvasOf(container: HTMLElement): HTMLCanvasElement {
  const found = container.querySelector('canvas');
  if (found === null) throw new Error('no canvas');
  return found;
}

function mount(overrides: Partial<LinkMapCanvasProps> = {}): {
  canvas: HTMLCanvasElement;
  image: HTMLElement;
  view: ReturnType<typeof render>;
  handle: { current: LinkMapCanvasHandle | null };
  props: LinkMapCanvasProps;
  rerender: (next: Partial<LinkMapCanvasProps>) => void;
  unmount: () => void;
} {
  const handle = createRef<LinkMapCanvasHandle>();
  const props: LinkMapCanvasProps = {
    nodes,
    edges,
    styleOf,
    clusterOf,
    nameOf,
    focus: NO_FOCUS,
    spokes: false,
    night: true,
    allLinks: false,
    panelRoom: 0,
    words: {
      chip: (count) => `+${String(count)} less linked: open the list`,
      ribbon: (a, b, n) => [`${a} and ${b}: ${String(n)} links`],
    },
    onMore: vi.fn(),
    reducedMotion: true,
    label: 'Map of internal links.',
    viewKey: `view-${Math.random()}`,
    onSelect: vi.fn(),
    describe: (id) => `Page ${id}`,
    ref: handle,
    ...overrides,
  };
  const view = render(<LinkMapCanvas {...props} />);
  flush();
  return {
    canvas: canvasOf(view.container),
    image: view.getByRole('group'),
    view,
    handle,
    props,
    rerender: (next) => view.rerender(<LinkMapCanvas {...props} {...next} />),
    unmount: view.unmount,
  };
}

const at = (handle: { current: LinkMapCanvasHandle | null }, id: string): readonly [number, number] => {
  const spot = handle.current?.screenOf(id);
  if (spot === null || spot === undefined) throw new Error(`page ${id} is not on the map`);
  return spot;
};

const click = (canvas: HTMLCanvasElement, [x, y]: readonly [number, number]): void => {
  fireEvent.pointerDown(canvas, { clientX: x, clientY: y, button: 0, pointerId: 1 });
  fireEvent.pointerUp(canvas, { clientX: x, clientY: y, button: 0, pointerId: 1 });
};

beforeEach(() => {
  frames = [];
  clock = 0;
  context = fakeContext();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as never);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(WIDTH);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(HEIGHT);
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn((callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    }),
  );
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly callback: () => void) {}
      observe(): void {
        this.callback();
      }
      disconnect(): void {}
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('LinkMapCanvas', () => {
  it('is a focusable group with the sentence as its name, sized to its box and the device pixel ratio, and draws on mount', () => {
    vi.stubGlobal('devicePixelRatio', 2);
    const { canvas, image } = mount();

    expect(image).toHaveAccessibleName('Map of internal links.');
    expect(image).toHaveAttribute('tabindex', '0');
    expect(canvas.width).toBe(WIDTH * 2);
    expect(canvas.height).toBe(HEIGHT * 2);
    expect(canvas.style.width).toBe(`${WIDTH}px`);
    expect(context.fillRect).toHaveBeenCalled();
  });

  it('puts every page in its own place at once with reduced motion', () => {
    const { handle } = mount();
    const spots = nodes.map((node) =>
      at(handle, node.id)
        .map((value) => Math.round(value))
        .join(','),
    );

    expect(new Set(spots).size).toBe(nodes.length);
  });

  it('selects a clicked page, and lets go on a click on the background', () => {
    const onSelect = vi.fn();
    const { canvas, handle, rerender } = mount({ onSelect });

    click(canvas, at(handle, 'b'));
    expect(onSelect).toHaveBeenLastCalledWith('b');

    rerender({ focus: { ...NO_FOCUS, selected: 'b', lit: new Set(['b']) } });
    flush(3);
    click(canvas, [3, 3]);
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it('never takes a drag for a click', () => {
    const onSelect = vi.fn();
    const { canvas, handle } = mount({ onSelect });
    const [x, y] = at(handle, 'b');

    fireEvent.pointerDown(canvas, { clientX: x, clientY: y, button: 0, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: x + 30, clientY: y + 10, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: x + 30, clientY: y + 10, button: 0, pointerId: 1 });

    expect(onSelect).not.toHaveBeenCalled();
  });

  it('holds a dragged page at the pointer, moves the pages it links with along, and sends them home on release', () => {
    const { canvas, handle } = mount();
    const homeB = at(handle, 'b');
    const homeA = at(handle, 'a');
    const [x, y] = homeB;

    fireEvent.pointerDown(canvas, { clientX: x, clientY: y, button: 0, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: x + 60, clientY: y, pointerId: 1 });
    flush();
    expect(at(handle, 'b')[0]).toBeCloseTo(x + 60, 0);
    // The page it links with follows by a share of the way
    expect(at(handle, 'a')[0]).toBeGreaterThan(homeA[0] + 1);
    expect(at(handle, 'a')[0]).toBeLessThan(homeA[0] + 60);

    fireEvent.pointerUp(canvas, { clientX: x + 60, clientY: y, button: 0, pointerId: 1 });
    flush();
    expect(at(handle, 'b')[0]).toBeCloseTo(homeB[0], 0);
    expect(at(handle, 'a')[0]).toBeCloseTo(homeA[0], 0);
  });

  it('zooms around the pointer on the wheel, within the limits', () => {
    const { canvas, handle } = mount();
    const gap = (): number =>
      Math.abs(at(handle, 'a')[0] - at(handle, 'b')[0]) + Math.abs(at(handle, 'a')[1] - at(handle, 'b')[1]);
    const before = gap();

    fireEvent.wheel(canvas, { clientX: WIDTH / 2, clientY: HEIGHT / 2, deltaY: -300 });
    flush();
    expect(gap()).toBeGreaterThan(before);

    for (let i = 0; i < 40; i += 1) fireEvent.wheel(canvas, { clientX: WIDTH / 2, clientY: HEIGHT / 2, deltaY: 1000 });
    flush();
    const smallest = gap();
    for (let i = 0; i < 40; i += 1) fireEvent.wheel(canvas, { clientX: WIDTH / 2, clientY: HEIGHT / 2, deltaY: 1000 });
    flush();
    expect(gap()).toBeCloseTo(smallest, 5);
  });

  it('pans on a drag of the background', () => {
    const { canvas, handle } = mount();
    const before = at(handle, 'a');

    fireEvent.pointerDown(canvas, { clientX: 5, clientY: 5, button: 0, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 45, clientY: 25, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: 45, clientY: 25, button: 0, pointerId: 1 });
    flush();

    expect(at(handle, 'a')[0] - before[0]).toBeCloseTo(40, 0);
    expect(at(handle, 'a')[1] - before[1]).toBeCloseTo(20, 0);
  });

  it('answers the handle: zoom in, then fit', () => {
    const { handle } = mount({ reducedMotion: true });
    const a0 = at(handle, 'a');
    const b0 = at(handle, 'b');
    const gap0 = Math.hypot(a0[0] - b0[0], a0[1] - b0[1]);

    act(() => handle.current?.zoomBy(2));
    flush();
    const a1 = at(handle, 'a');
    const b1 = at(handle, 'b');
    expect(Math.hypot(a1[0] - b1[0], a1[1] - b1[1])).toBeGreaterThan(gap0 * 1.5);

    act(() => handle.current?.fit());
    flush();
    const a2 = at(handle, 'a');
    const b2 = at(handle, 'b');
    expect(Math.hypot(a2[0] - b2[0], a2[1] - b2[1])).toBeCloseTo(gap0, 3);
  });

  it('opens a fan: pages that link to the selected page on the left, pages it links to on the right', () => {
    const focus: MapFocus = {
      selected: 'a',
      sources: new Set(['b']),
      targets: new Set(['b', 'c']),
      lit: new Set(['a', 'b', 'c']),
      searching: false,
    };
    const { handle, rerender } = mount();
    rerender({ focus });
    flush(3);

    // b both links to and is linked from a: it stands on the right with the targets
    expect(at(handle, 'c')[0]).toBeGreaterThan(at(handle, 'a')[0]);
    expect(at(handle, 'b')[0]).toBeGreaterThan(at(handle, 'a')[0]);
  });

  it('nudges pages near the pointer only without a selected page', () => {
    const { canvas, handle, rerender } = mount({ reducedMotion: false });
    flush(60);
    const resting = at(handle, 'b');
    const [x, y] = resting;

    // The pointer is a little off the page, so it pushes rather than holds it
    fireEvent.pointerMove(canvas, { clientX: x - 20, clientY: y, pointerId: 1 });
    flush(30);
    expect(at(handle, 'b')[0]).toBeGreaterThan(resting[0] + 1);

    fireEvent.pointerLeave(canvas);
    flush(120);
    rerender({
      focus: {
        selected: 'a',
        sources: new Set(['b']),
        targets: new Set(['c']),
        lit: new Set(['a', 'b', 'c']),
        searching: false,
      },
    });
    flush(120);
    const fanned = at(handle, 'b');
    fireEvent.pointerMove(canvas, { clientX: fanned[0] - 20, clientY: fanned[1], pointerId: 1 });
    flush(30);
    expect(Math.abs(at(handle, 'b')[0] - fanned[0])).toBeLessThan(2);
  });

  it('schedules no frame while nothing moves and the pointer is outside', () => {
    const { canvas } = mount({ reducedMotion: true });

    expect(flush(5)).toBe(0);

    fireEvent.pointerMove(canvas, { clientX: 100, clientY: 100, pointerId: 1 });
    expect(frames.length).toBeGreaterThan(0);
    flush();
    fireEvent.pointerLeave(canvas);
    expect(flush(5)).toBe(0);
  });

  it('clears its colours and repaints when the theme class of the root changes', async () => {
    mount();
    const read = vi.spyOn(window, 'getComputedStyle');
    const fills = vi.mocked(context.fillRect).mock.calls.length;

    document.documentElement.classList.toggle('dark');
    await act(async () => {
      await Promise.resolve();
    });
    flush();

    expect(read).toHaveBeenCalled();
    expect(vi.mocked(context.fillRect).mock.calls.length).toBeGreaterThan(fills);
    document.documentElement.classList.remove('dark');
  });

  it('lets a selected page go on Escape, unless something over the map has the keys', () => {
    const onSelect = vi.fn();
    const blocked = vi.fn(() => false);
    const focus: MapFocus = { ...NO_FOCUS, selected: 'b', lit: new Set(['b']) };
    mount({ onSelect, focus, blocked });

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onSelect).toHaveBeenCalledWith(null);

    onSelect.mockClear();
    blocked.mockReturnValue(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('does nothing on Escape when no page is selected', () => {
    const onSelect = vi.fn();
    mount({ onSelect });

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onSelect).not.toHaveBeenCalled();
  });

  describe('keyboard', () => {
    const key = (host: HTMLElement, name: string): void => {
      fireEvent.keyDown(host, { key: name });
      flush();
    };

    it('lands on the most linked page on the first arrow, then moves to the nearest linked page that way', () => {
      const onSelect = vi.fn();
      const { image, handle, view } = mount({ onSelect });
      image.focus();
      const status = within(view.container).getByRole('status');

      key(image, 'ArrowRight');
      expect(status).toHaveTextContent('Page a');
      expect(onSelect).not.toHaveBeenCalled();

      // An arrow towards b, the way the clouds happen to lie: it reaches a linked page, never stays or jumps to d
      const [ax, ay] = at(handle, 'a');
      const [bx, by] = at(handle, 'b');
      const arrow =
        Math.abs(bx - ax) >= Math.abs(by - ay)
          ? bx > ax
            ? 'ArrowRight'
            : 'ArrowLeft'
          : by > ay
            ? 'ArrowDown'
            : 'ArrowUp';
      key(image, arrow);
      expect(status).toHaveTextContent(/Page [bc]/);
      const east = status.textContent?.slice(-1) ?? '';

      key(image, 'Enter');
      expect(onSelect).toHaveBeenCalledWith(east);
    });

    it('moves the selection to a linked page of the fan, and says the selected page', () => {
      const onSelect = vi.fn();
      const focus: MapFocus = {
        selected: 'a',
        sources: new Set(['b']),
        targets: new Set(['c']),
        lit: new Set(['a', 'b', 'c']),
        searching: false,
      };
      const { image, view } = mount({ onSelect, focus });
      flush(3);
      image.focus();
      expect(within(view.container).getByRole('status')).toHaveTextContent('Page a');

      key(image, 'ArrowRight');
      expect(onSelect).toHaveBeenCalledWith('c');
      onSelect.mockClear();
      key(image, 'ArrowLeft');
      expect(onSelect).toHaveBeenCalledWith('b');
    });

    it('zooms on plus and minus, and keeps the keys to itself only while focused', () => {
      const { image, handle } = mount();
      const gap = (): number =>
        Math.abs(at(handle, 'a')[0] - at(handle, 'b')[0]) + Math.abs(at(handle, 'a')[1] - at(handle, 'b')[1]);
      const before = gap();
      key(image, '+');
      expect(gap()).toBeGreaterThan(before);
      key(image, '-');
      key(image, '-');
      expect(gap()).toBeLessThan(before);

      const event = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
      document.body.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    });
  });

  it('keeps a selected page with no link in its cloud and opens no fan', () => {
    const { handle, rerender } = mount();
    const home = at(handle, 'd');
    rerender({
      focus: { selected: 'd', sources: new Set(), targets: new Set(), lit: new Set(['d']), searching: false },
    });
    flush(3);
    expect(at(handle, 'd')[0]).toBeCloseTo(home[0], 0);
    expect(at(handle, 'd')[1]).toBeCloseTo(home[1], 0);
  });

  it('shows a path: the pages stay reachable, so another second page can be picked', () => {
    const { handle, canvas, rerender } = mount();
    const onSelect = vi.fn();
    rerender({ route: ['a'], onSelect });
    flush(3);
    click(canvas, at(handle, 'c'));
    expect(onSelect).toHaveBeenCalledWith('c');
    rerender({ route: ['a', 'b'], onSelect });
    flush(3);
    onSelect.mockClear();
    click(canvas, at(handle, 'c'));
    expect(onSelect).toHaveBeenCalledWith('c');
  });

  it('brings the camera to a path, inside the room the panel leaves', () => {
    const { handle, canvas, rerender } = mount({ panelRoom: 320 });
    // The reader has zoomed into a corner, so the pages of the path are out of sight
    for (let i = 0; i < 12; i += 1) fireEvent.wheel(canvas, { clientX: WIDTH - 10, clientY: 10, deltaY: -600 });
    flush(3);
    rerender({ route: ['a', 'b'] });
    flush(30);
    // Both pages of the path stand on the map, left of the panel, which takes the right 320 pixels
    for (const id of ['a', 'b']) {
      expect(at(handle, id)[0]).toBeGreaterThan(0);
      expect(at(handle, id)[0]).toBeLessThan(WIDTH - 320);
      expect(at(handle, id)[1]).toBeGreaterThan(0);
      expect(at(handle, id)[1]).toBeLessThan(HEIGHT);
    }
  });

  describe('the redesign', () => {
    const calls = (name: string): unknown[][] =>
      (context[name as keyof CanvasRenderingContext2D] as unknown as { mock: { calls: unknown[][] } }).mock.calls;

    it('tells the first press, and opens the list of a side when its chip is pressed', () => {
      const many = Array.from({ length: 40 }, (_, i) => ({ id: `n${i}`, in: 1, out: 0 }));
      const everyone = [{ id: 'me', in: 0, out: 40 }, ...many];
      const onMore = vi.fn();
      const onPress = vi.fn();
      const { canvas, rerender } = mount({
        nodes: everyone,
        edges: many.map((n) => ({ from: 'me', to: n.id })),
        onMore,
        onPress,
        panelRoom: 320,
      });
      fireEvent.pointerDown(canvas, { clientX: 5, clientY: 5, button: 0, pointerId: 1 });
      fireEvent.pointerUp(canvas, { clientX: 5, clientY: 5, button: 0, pointerId: 1 });
      expect(onPress).toHaveBeenCalledTimes(1);

      rerender({
        focus: {
          selected: 'me',
          sources: new Set(),
          targets: new Set(many.map((n) => n.id)),
          lit: new Set(),
          searching: false,
        },
      });
      flush(30);
      const chip = calls('fillText').find((call) => String(call[0]).startsWith('+28'));
      expect(chip).toBeDefined();
      click(canvas, [Number(chip?.[1]), Number(chip?.[2])]);
      expect(onMore).toHaveBeenCalledWith('right');
    });

    it('shows the count each way over a ribbon when the pointer is on it', () => {
      const two = [
        { id: 'a', in: 1, out: 1 },
        { id: 'b', in: 1, out: 0 },
        { id: 'c', in: 0, out: 1 },
        { id: 'd', in: 1, out: 0 },
      ];
      const { canvas } = mount({
        nodes: two,
        edges: [
          { from: 'a', to: 'c' },
          { from: 'c', to: 'b' },
          { from: 'c', to: 'd' },
        ],
        clusterOf: (id) => (id === 'a' || id === 'b' ? { key: 'g1', label: 'One' } : { key: 'g2', label: 'Two' }),
        reducedMotion: true,
      });
      flush(2);
      const curve = calls('quadraticCurveTo').at(-1);
      expect(curve).toBeDefined();
      // The curve ran from a hub: find the move that began it, the last move before the quad curve
      const moveBefore = calls('moveTo').at(-1) as number[];
      const [cx, cy, bx, by] = curve as number[];
      const from = moveBefore.length === 2 ? moveBefore : [0, 0];
      const middle: [number, number] = [
        0.25 * (from[0] ?? 0) + 0.5 * (cx ?? 0) + 0.25 * (bx ?? 0),
        0.25 * (from[1] ?? 0) + 0.5 * (cy ?? 0) + 0.25 * (by ?? 0),
      ];
      fireEvent.pointerMove(canvas, { clientX: middle[0], clientY: middle[1], pointerId: 1 });
      flush(2);
      const words = calls('fillText').map((call) => String(call[0]));
      expect(words.some((word) => word.includes(' and ') && word.includes('links'))).toBe(true);
    });
  });

  it('cancels its frame and removes its listeners on unmount', () => {
    const onSelect = vi.fn();
    const focus: MapFocus = { ...NO_FOCUS, selected: 'b', lit: new Set(['b']) };
    const { unmount } = mount({ onSelect, focus });

    unmount();
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onSelect).not.toHaveBeenCalled();
    expect(cancelAnimationFrame).toHaveBeenCalled();
  });
});
