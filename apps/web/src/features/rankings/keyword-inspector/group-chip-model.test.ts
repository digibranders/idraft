import { describe, expect, it } from 'vitest';

import { groupChipOf } from './group-chip-model';

describe('groupChipOf', () => {
  it('has no chip for a keyword in no group', () => {
    expect(groupChipOf([])).toBeNull();
  });

  it('names the only group and adds no count', () => {
    expect(groupChipOf([{ path: 'Brand' }])).toEqual({ first: 'Brand', more: 0, all: 'Brand' });
  });

  it('names the first group and counts the others, with every group in the full text', () => {
    expect(groupChipOf([{ path: 'Brand' }, { path: 'Product/Pricing' }, { path: 'Blog' }])).toEqual({
      first: 'Brand',
      more: 2,
      all: 'Brand, Product/Pricing, Blog',
    });
  });
});
