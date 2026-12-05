export type AddMenuItemId = 'add' | 'import';

/** The ways to add keywords one member may use: an item appears only when the member may use it. */
export function addMenuItemIds({
  canWrite,
  canImport,
}: Readonly<{ canWrite: boolean; canImport: boolean }>): AddMenuItemId[] {
  return [...(canWrite ? (['add'] as const) : []), ...(canImport ? (['import'] as const) : [])];
}
