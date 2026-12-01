import { act, fireEvent, render } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sectionTree, visible } from '@/lib/internal-links/graph-tree';
import { GRAPH_DEFAULTS, linkIndex } from '@/lib/internal-links/graph-view';
import type { MapFocus } from '@/lib/internal-links/map-focus';

import {
  LinkGraphCanvas,
  forgetGraphPlaces,
  type LinkGraphCanvasHandle,
  type LinkGraphCanvasProps,
} from './link-graph-canvas';

const WIDTH = 900;
const HEIGHT = 600;
const NO_FOCUS: MapFocus = { selected: null, sources: new Set(), targets: new Set(), lit: null, searching: false };

const pages = [
  { id: 'h', path: '/' },
  { id: 'a', path: '/blog' },
  { id: 'b', path: '/blog/one' },
  { id: 'c', path: '/blog/two' },
  { id: 'd', path: '/about' },
];
const tree = sectionTree({ pages, home: 'h' });
const index = linkIndex(
  pages.map((page) => page.id),
  [
    { from: 'd', to: 'b' },
    { from: 'b', to: 'c' },
  ],
);
const styleOf = (): { token: string } => ({ token: 'chart-1' });
const nameOf = (id: string): string => `name-${id}`;
const pathOf = (id: string): string => pages.find((page) => page.id === id)?.path ?? '';

/** A stand-in 2D context: every method is a spy, text is measured as six pixels a letter. */
function fakeContext(): CanvasRenderingContext2D {
  const methods = new Map<string, unknown>();
  return new Proxy({} as Record<string, unknown>, {
    get: (store, key: string) => {
      if (key in store) return store[key];
      if (key === 'measureText') return (words: string) => ({ width: words.length * 6 });
      if (key === 'getImageData') return () => ({ data: [10, 20, 30, 255] });
      if (key === 'createRadialGradient') return () => ({ addColorStop: vi.fn() });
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

function flush(rounds = 1): void {
  for (let i = 0; i < rounds; i += 1) {
    const queued = frames;
    frames = [];
    clock += 16;
    act(() => {
      for (const callback of queued) callback(clock);
    });
  }
}

function mount(overrides: Partial<LinkGraphCanvasProps> = {}): {
  canvas: HTMLCanvasElement;
  group: HTMLElement;
  view: ReturnType<typeof render>;
  handle: { current: LinkGraphCanvasHandle | null };
  props: LinkGraphCanvasProps;
  rerender: (next: Partial<LinkGraphCanvasProps>) => void;
} {
  const handle = createRef<LinkGraphCanvasHandle>();
  const props: LinkGraphCanvasProps = {
    dataKey: `run-${String(Math.random())}`,
    treeKey: 'address',
    tree,
    shown: visible(tree),
    folders: tree.folders,
    layout: 'diagram',
    options: GRAPH_DEFAULTS,
    colourBy: 'group',
    night: false,
    styleOf,
    nameOf,
    pathOf,
    linksIn: index.linksIn,
    linksOut: index.linksOut,
    focus: NO_FOCUS,
    light: null,
    panelRoom: 0,
    topRoom: 44,
    words: {
      chip: (count) => `+${String(count)} less linked`,
      outside: (count) => `${String(count)} more`,
      facts: (id) => `facts of ${id}`,
      site: 'example.com',
      unreached: 'Not reached',
    },
    describe: (id) => `Page ${id}`,
    label: 'Map of internal links.',
    reducedMotion: true,
    onSelect: vi.fn(),
    onMore: vi.fn(),
    onFold: vi.fn(),
    onMenu: vi.fn(),
    onZoom: vi.fn(),
    ref: handle,
    ...overrides,
  };
  const view = render(<LinkGraphCanvas {...props} />);
  flush(2);
  const canvas = view.container.querySelector('canvas');
  if (canvas === null) throw new Error('no canvas');
  return {
    canvas,
    group: view.getByRole('group'),
    view,
    handle,
    props,
    rerender: (next) => {
      view.rerender(<LinkGraphCanvas {...props} {...next} />);
      flush(2);
    },
  };
}

const at = (handle: { current: LinkGraphCanvasHandle | null }, id: string): readonly [number, number] => {
  const spot = handle.current?.screenOf(id);
  if (spot === null || spot === undefined) throw new Error(`node ${id} is not in view`);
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
  forgetGraphPlaces();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as never);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(WIDTH);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(HEIGHT);
  HTMLCanvasElement.prototype.setPointerCapture = vi.fn();
  HTMLCanvasElement.prototype.releasePointerCapture = vi.fn();
  HTMLCanvasElement.prototype.hasPointerCapture = vi.fn(() => false);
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
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('LinkGraphCanvas', () => {
  it('is a focusable group named by its sentence, with every node of the tree in view and apart', () => {
    const { group, canvas, handle, props } = mount();

    expect(group).toHaveAccessibleName('Map of internal links.');
    expect(group).toHaveAttribute('tabindex', '0');
    expect(canvas.width).toBe(WIDTH);
    const spots = ['h', 'a', 'b', 'c', 'd'].map((id) => at(handle, id));
    for (const [x, y] of spots) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(WIDTH);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(HEIGHT);
    }
    expect(new Set(spots.map(([x, y]) => `${String(Math.round(x))},${String(Math.round(y))}`)).size).toBe(5);
    expect(props.onZoom).toHaveBeenCalled();
  });

  it('selects a page on a click, after the wait a double-click needs, and lets go on the background', () => {
    const { canvas, handle, props } = mount();

    click(canvas, at(handle, 'd'));
    expect(props.onSelect).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(300));
    expect(props.onSelect).toHaveBeenCalledWith('d');

    click(canvas, [4, HEIGHT - 4]);
    expect(props.onSelect).toHaveBeenLastCalledWith(null);
  });

  it('folds on a double-click of a node with pages under it, without selecting it', () => {
    const { canvas, handle, props } = mount();
    const [x, y] = at(handle, 'a');

    click(canvas, [x, y]);
    click(canvas, [x, y]);
    fireEvent.dblClick(canvas, { clientX: x, clientY: y });
    act(() => vi.advanceTimersByTime(300));

    expect(props.onFold).toHaveBeenCalledWith('a');
    expect(props.onSelect).not.toHaveBeenCalled();

    // A page with nothing under it has nothing to fold
    const [lx, ly] = at(handle, 'd');
    fireEvent.dblClick(canvas, { clientX: lx, clientY: ly });
    expect(props.onFold).toHaveBeenCalledTimes(1);
  });

  it('asks for the menu of the node under the pointer, or of the background', () => {
    const { canvas, handle, props } = mount();
    const [x, y] = at(handle, 'a');

    fireEvent.contextMenu(canvas, { clientX: x, clientY: y });
    expect(props.onMenu).toHaveBeenLastCalledWith({ id: 'a', x, y });
    fireEvent.contextMenu(canvas, { clientX: 4, clientY: HEIGHT - 4 });
    expect(props.onMenu).toHaveBeenLastCalledWith({ id: null, x: 4, y: HEIGHT - 4 });
  });

  it('moves between pages with the arrow keys, says where it stands, selects on Enter and zooms on plus', () => {
    const { group, view, props } = mount();
    group.focus();

    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(view.getByRole('status')).toHaveTextContent('Page h');
    fireEvent.keyDown(group, { key: 'Enter' });
    expect(props.onSelect).toHaveBeenCalledWith('h');

    fireEvent.keyDown(group, { key: 'ContextMenu' });
    expect(props.onMenu).toHaveBeenCalledWith(expect.objectContaining({ id: 'h' }));

    const before = vi.mocked(props.onZoom).mock.calls.at(-1)?.[0] ?? 0;
    fireEvent.keyDown(group, { key: '+' });
    expect(vi.mocked(props.onZoom).mock.calls.at(-1)?.[0]).toBeGreaterThan(before);
  });

  it('puts a selected page between the pages that link to it and the pages it links to, and takes the rest away', () => {
    const { handle, rerender, view } = mount();

    rerender({ focus: { ...NO_FOCUS, selected: 'b' } });

    const [bx] = at(handle, 'b');
    expect(at(handle, 'd')[0]).toBeLessThan(bx);
    expect(at(handle, 'c')[0]).toBeGreaterThan(bx);
    expect(handle.current?.screenOf('h')).toBeNull();
    expect(view.getByRole('status')).toHaveTextContent('Page b');

    rerender({ focus: NO_FOCUS });
    expect(handle.current?.screenOf('h')).not.toBeNull();
  });

  it('dims the pages outside the links a menu lit and lays out a tree and a 3D picture', () => {
    const { handle, rerender } = mount({ layout: 'tree' });
    // A tree: a parent stands left of its children, in the middle of them
    expect(at(handle, 'a')[0]).toBeLessThan(at(handle, 'b')[0]);
    expect(at(handle, 'b')[0]).toBeCloseTo(at(handle, 'c')[0], 0);

    rerender({ layout: '3d' });
    expect(handle.current?.screenOf('a')).not.toBeNull();

    rerender({ layout: '3d', light: { pairs: [['d', 'b']], inside: new Set(['b']), lit: new Set(['b', 'd']) } });
    expect(handle.current?.screenOf('b')).not.toBeNull();
    // A page out of the light is still drawn, faint, and is not a target any more
    expect(handle.current?.screenOf('c')).toBeNull();
  });
});
