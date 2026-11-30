import { describe, expect, it } from 'vitest';

import { nearestInDirection, type Place } from './map-keys';

const here: Place = { id: 'me', x: 0, y: 0 };
const around: Place[] = [
  { id: 'right-near', x: 50, y: 5 },
  { id: 'right-far', x: 200, y: 0 },
  { id: 'left', x: -80, y: 0 },
  { id: 'up', x: 0, y: -60 },
  { id: 'down-diagonal', x: 60, y: 60 },
  { id: 'wide', x: 40, y: 30 },
];

describe('nearestInDirection', () => {
  it('goes to the nearest page that way', () => {
    expect(nearestInDirection(here, around, 'right')).toBe('right-near');
    expect(nearestInDirection(here, around, 'left')).toBe('left');
    expect(nearestInDirection(here, around, 'up')).toBe('up');
  });

  it('prefers a page straight ahead over a nearer one off to the side', () => {
    const list: Place[] = [
      { id: 'side', x: 30, y: 28 },
      { id: 'ahead', x: 60, y: 0 },
    ];
    expect(nearestInDirection(here, list, 'right')).toBe('ahead');
  });

  it('is null when no page lies that way, and never the page itself', () => {
    expect(nearestInDirection(here, [here], 'right')).toBeNull();
    expect(nearestInDirection(here, [{ id: 'a', x: 0, y: -5 }], 'down')).toBeNull();
    expect(nearestInDirection(here, [], 'up')).toBeNull();
  });

  it('breaks a tie by id', () => {
    const list: Place[] = [
      { id: 'b', x: 10, y: 0 },
      { id: 'a', x: 10, y: 0 },
    ];
    expect(nearestInDirection(here, list, 'right')).toBe('a');
  });
});
