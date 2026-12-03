/**
 * The project setting of the paid read (`site_footprint.enabled` of the project settings): kept in memory, read by the
 * Site footprint routes and written by the project settings route. On, so the page shows data; `resetFootprintMock` puts
 * it back (tests).
 */
let enabled = true;

export const footprintEnabled = (): boolean => enabled;
export const setFootprintEnabled = (value: boolean): void => {
  enabled = value;
};
