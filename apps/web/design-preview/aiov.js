/* global window, location, console */
/**
 * The AI visibility Overview of the static preview (route #/ai).
 * Spec: docs/superpowers/specs/2026-11-16-ai-overview-redesign-design.md.
 *
 * This module is the page: the header, the scope controls (Platform, Group, compare, branded) and the card grid. The
 * numbers come from aiov-data.js, the cards from aiov-registry.js, the layout (which cards, in what order, at what
 * width) from aiov-layout.js, and customize mode from aiov-customize.js. Every control writes the address and the
 * whole page draws again from one scope, so every number has one denominator (inventory R12).
 */
import { RUNS, buildModel } from './aiov-data.js';
import { disposeCharts } from './aiov-charts.js';
import { createSelect, groupOptions, platformOptions, readUrl, setScope, state, subscribe } from './aiov-controls.js';
import { initCompetitorDrawer, openCompetitor, refreshCompetitorDrawer } from './aiov-competitor.js';
import { createCustomizer } from './aiov-customize.js';
import { cardFrame, el, emptyBody, engineName, icon } from './aiov-parts.js';
import { cardDef } from './aiov-registry.js';
import { popover, toast } from './perf-ui.js';
import { mountTopBarActions, topBarMenuButton } from './topbar-actions.js';

const ui = window.PreviewUI;
const view = ui.$('[data-view="ai"]');

// -------------------------------------------------------------------------------------------------
// Static parts: header, scope bar, the grid

const grid = el('div', 'grid grid-cols-1 @2xl:grid-cols-12 gap-4');
const custom = createCustomizer({ grid, onChange: () => render() });

// As in the app, the page name is in the top bar; the heading stays for screen readers only (11 section 3)
const title = el('h1', 'sr-only', 'AI visibility overview');
// The freshness text does not depend on the scope. It sits in the toolbar when there is room, at the foot otherwise.
const UPDATED = `AI updated ${RUNS.last}`;
const meta = el('span', 'hidden 2xl:inline type-meta whitespace-nowrap', UPDATED);
const footnote = el('p', '2xl:hidden type-meta', UPDATED);
meta.title = footnote.title = RUNS.lastFull;
const status = el('div', 'flex items-center gap-x-3 min-w-0');
status.append(meta, custom.badge);
const actions = el('div', 'flex items-center gap-2');
// Export is a button of the top bar, with a menu of one item, as in the app
mountTopBarActions('ai', () => [topBarMenuButton('download', 'Export', [{ iconName: 'file-chart-column', label: 'Excel workbook', run: () => toast({ title: 'The Excel workbook is not in this preview', description: 'The export is built in the app.', tone: 'info' }) }, { iconName: 'file-text', label: 'Numbers (CSV)', run: () => toast({ title: 'Exported the numbers of the Overview', tone: 'success' }) }])]);
// The app's "More actions": copy the link, show the setup steps
const moreButton = el('button', 'size-control-sm shrink-0 rounded-md border border-border bg-surface flex items-center justify-center text-foreground hover:bg-surface-hover');
moreButton.type = 'button';
moreButton.dataset.tip = 'More actions';
moreButton.setAttribute('aria-label', 'More actions');
moreButton.append(icon('ellipsis', 'size-icon-sm'));
popover(moreButton, (panel, api) => {
  panel.classList.add('p-1');
  [['link-2', 'Copy link', () => toast({ title: 'Link copied', tone: 'success' })], ['list-checks', 'Show setup steps', () => toast({ title: 'The setup steps are not part of the preview', tone: 'info' })]].forEach(([iconName, label, run]) => {
    const item = el('button', 'w-full min-h-9 px-2 rounded-md flex items-center gap-2 type-body text-foreground text-left hover:bg-surface-hover focus-visible:bg-surface-hover');
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.append(icon(iconName, 'size-icon-sm text-foreground-tertiary'), el('span', 'flex-1 truncate', label));
    item.addEventListener('click', () => {
      api.close();
      run();
    });
    panel.append(item);
  });
}, { label: 'More actions' });
actions.append(custom.presetsButton, custom.toggle, moreButton);

const scopeBar = el('div', 'grid grid-cols-2 gap-2 w-full sm:w-auto sm:flex sm:flex-wrap sm:items-center');
scopeBar.setAttribute('aria-label', 'Scope');
const compareSelect = createSelect({
  name: 'Compare with',
  options: [
    { id: 'prev', label: 'vs previous period' },
    { id: 'year', label: 'vs same period last year' },
    { id: 'off', label: 'No comparison' },
  ],
  get: () => (!state.compare ? 'off' : state.compareKind === 'year' ? 'year' : 'prev'),
  set: (id) => setScope({ compare: id !== 'off', compareKind: id === 'year' ? 'year' : 'previous' }),
  width: 'min-w-52',
  triggerWidth: 'sm:w-52',
});
// Platform and Group narrow the numbers, so they are filters of the "+ Filter" bar, as on Keywords
const FILTERS = [
  { key: 'platform', title: 'Platform', options: platformOptions, searchable: false },
  { key: 'group', title: 'Group', options: groupOptions, searchable: true },
];
const filterBar = el('div', 'flex min-w-0 flex-wrap items-center gap-2');
const labelOf = (filter) => filter.options.find((option) => option.id === state[filter.key])?.label ?? '';
function optionPanel(panel, api, filter) {
  panel.replaceChildren(el('p', 'px-2 pb-1 type-label text-foreground-secondary', filter.title));
  filter.options.forEach((option) => {
    const item = el('button', 'group w-full h-control-sm px-2 rounded-md flex items-center gap-2 whitespace-nowrap type-body text-foreground text-left hover:bg-surface-hover focus-visible:bg-surface-hover');
    item.type = 'button';
    item.setAttribute('role', 'menuitemradio');
    item.setAttribute('aria-checked', String(option.id === state[filter.key]));
    item.append(el('span', 'size-icon-sm shrink-0 text-primary-text', ''), el('span', 'truncate', option.label));
    if (option.id === state[filter.key]) item.firstChild.append(icon('check', 'size-icon-sm'));
    item.addEventListener('click', () => {
      api.close();
      setScope({ [filter.key]: option.id });
    });
    panel.append(item);
  });
}
function drawFilters() {
  const add = el('button', 'relative inline-flex shrink-0 items-center justify-center gap-2 rounded-md border border-transparent bg-transparent h-control px-3 type-body-strong whitespace-nowrap text-foreground-secondary hover:bg-surface-hover hover:text-foreground aria-expanded:bg-surface-selected');
  add.type = 'button';
  add.setAttribute('aria-label', 'Add a filter');
  add.append(icon('plus', 'shrink-0 size-icon'), 'Filter');
  popover(add, (panel, api) => {
    panel.classList.add('p-1');
    panel.append(el('p', 'px-2 pt-1 pb-1 type-label text-foreground-secondary', 'Filter by'));
    FILTERS.forEach((filter) => {
      const item = el('button', 'w-full h-control-sm px-2 rounded-md flex items-center gap-2 type-body text-foreground text-left hover:bg-surface-hover focus-visible:bg-surface-hover');
      item.type = 'button';
      item.setAttribute('role', 'menuitem');
      item.append(el('span', 'flex-1', filter.title), icon('chevron-right', 'size-icon-sm text-foreground-tertiary'));
      item.addEventListener('click', () => {
        panel.replaceChildren();
        optionPanel(panel, api, filter);
      });
      panel.append(item);
    });
  }, { label: 'Add a filter' });
  const chips = FILTERS.filter((filter) => state[filter.key] !== 'all').map((filter) => {
    const chip = el('span', 'inline-flex h-control items-center rounded-md border border-border bg-surface pr-1.5 type-body text-foreground');
    const edit = el('button', 'h-full pl-3 pr-1 rounded-l-md whitespace-nowrap hover:bg-surface-hover focus-visible:focus-ring');
    edit.type = 'button';
    edit.textContent = `${filter.title}: ${labelOf(filter)}`;
    edit.setAttribute('aria-label', `${filter.title}: ${labelOf(filter)}. Edit filter`);
    popover(edit, (panel, api) => {
      panel.classList.add('p-1');
      optionPanel(panel, api, filter);
    }, { label: filter.title });
    const remove = el('button', 'ml-1 size-6 shrink-0 rounded-md flex items-center justify-center text-foreground-tertiary hover:bg-surface-hover hover:text-foreground focus-visible:focus-ring');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remove filter ${filter.title}: ${labelOf(filter)}`);
    remove.append(icon('x', 'size-icon-sm'));
    remove.addEventListener('click', () => setScope({ [filter.key]: 'all' }));
    chip.append(edit, remove);
    return chip;
  });
  filterBar.replaceChildren(...chips, add);
}
// Always in its place, invisible while the scope is the default, so it never moves the row (the app's Reset scope)
const reset = el('button', 'size-control shrink-0 rounded-md flex items-center justify-center text-foreground-secondary hover:bg-surface-hover hover:text-foreground');
reset.type = 'button';
reset.dataset.tip = 'Reset scope';
reset.setAttribute('aria-label', 'Reset scope');
reset.append(icon('undo-2', 'size-icon'));
reset.addEventListener('click', () => setScope({ platform: 'all', group: 'all', branded: 'exclude', compare: true, compareKind: 'previous', metric: 'visibility' }));
scopeBar.append(filterBar, compareSelect.trigger, reset);

// One compact toolbar, as in the app: the scope on the left, the status and the actions on the right. Nothing in it
// changes size with the scope: the compare select has a fixed width.
// It stays under the top bar while the page scrolls, so the scope can be changed from any card. The negative margins
// and the padding cancel out: unstuck, it sits exactly where it would without them.
const toolbar = el('section', 'sticky top-13 z-(--z-sticky) -mx-3 md:-mx-4 lg:-mx-5 -my-2 px-3 md:px-4 lg:px-5 py-2 bg-background flex flex-wrap items-center gap-x-4 gap-y-2');
toolbar.setAttribute('aria-label', 'Scope and actions');
const right = el('div', 'flex items-center gap-x-4 min-w-0 ml-auto');
right.append(status, actions);
toolbar.append(title, scopeBar, right);
view.replaceChildren(toolbar, grid, footnote, custom.bar, custom.live);

// -------------------------------------------------------------------------------------------------
// Drawing

function safeBuild(def, ctx) {
  try {
    return def.build(ctx);
  } catch (error) {
    console.error(`AI visibility card "${def.key}" failed`, error);
    return cardFrame({ key: `error.${def.key}`, title: def.title, body: emptyBody('This card could not be drawn', 'Reload the preview. The error is in the console.') });
  }
}

function render() {
  disposeCharts();
  // The charts are gone, the drawer's trend with them: an open competitor drawer draws itself again
  refreshCompetitorDrawer();
  const scope = { ...state };
  const model = buildModel(scope);
  // With one group selected, cards can show the project value beside it
  const ctx = { model, scope, compare: state.compare, baseline: scope.group === 'all' ? null : buildModel({ ...scope, group: 'all' }), openCompetitor };
  compareSelect.refresh();
  drawFilters();
  reset.classList.toggle('invisible', state.platform === 'all' && state.group === 'all' && state.compare && state.compareKind === 'previous' && state.metric === 'visibility');
  custom.updateBar();

  grid.replaceChildren();
  if (model.prompts.length === 0) {
    const empty = cardFrame({ key: 'empty', title: 'No prompts in this scope', body: emptyBody('Nothing to show', 'No prompts match this group and branded setting. Reset the scope.') });
    empty.className += ' @2xl:col-span-12';
    grid.append(empty);
    return;
  }

  const items = custom.current().cards;
  items.forEach((item) => {
    const def = cardDef(item.type);
    // Why a card has nothing for this scope: the platform does not measure it, or it compares groups
    const unavailableText = scope.platform !== 'all' ? `${def.title} is not measured on ${engineName(scope.platform)}. Choose All platforms or another platform.` : `${def.title} compares groups, so it needs All groups.`;
    grid.append(custom.frameFor(item, safeBuild(def, ctx), { unavailableText }));
  });
  if (custom.customizing()) grid.append(custom.addSlot());
  else if (items.length === 0) {
    const empty = cardFrame({ key: 'empty', title: 'This page has no cards', body: emptyBody('Nothing on the page', 'Choose Customize, then Start from a preset or Add card.') });
    empty.className += ' @2xl:col-span-12';
    grid.append(empty);
  }
}

subscribe(render);
// After the page: when the scope changes the page draws first (and clears its charts), then the open drawer follows
initCompetitorDrawer();
window.addEventListener('preview-route', (event) => {
  if (event.detail.view !== 'ai') return;
  readUrl();
  custom.sync();
  render();
});
if (location.hash.startsWith('#/ai')) {
  readUrl();
  render();
}
