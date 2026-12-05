import { describe, expect, it } from 'vitest';

import { addMenuItemIds } from './add-menu';

describe('addMenuItemIds', () => {
  it('lists both ways for a member who may write and import', () => {
    expect(addMenuItemIds({ canWrite: true, canImport: true })).toEqual(['add', 'import']);
  });

  it('lists only Add keywords for a member who may only write', () => {
    expect(addMenuItemIds({ canWrite: true, canImport: false })).toEqual(['add']);
  });

  it('lists only the import for a member who may only import', () => {
    expect(addMenuItemIds({ canWrite: false, canImport: true })).toEqual(['import']);
  });

  it('lists nothing for a member who may do neither, so there is no Add button', () => {
    expect(addMenuItemIds({ canWrite: false, canImport: false })).toEqual([]);
  });
});
