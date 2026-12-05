# Keywords: page actions move to the top bar

Owner request, 2026-12-05. First step of a header and top bar redesign that starts on Keywords and later
reaches the other pages. The real app changes first; the design preview copies it in the same branch.

## Decisions

| Topic | Decision |
|---|---|
| Export | Moves to the top bar as an icon-only button (`Download`). A click opens the existing menu: Excel, CSV. |
| Add | Moves to the top bar as an icon-only primary button (`Plus`). A click opens a menu: Add keywords, Import from file. It replaces the split button. Each item appears only when the user may use it (today's `canWrite` and `canImport` rules). |
| Sync | Moves to the top bar as an icon-only button (`RefreshCw`). The tooltip says what it syncs and when it last synced, for example "Sync Search Console. Last synced 3 days ago". Busy and wait states stay as they are today. |
| "Synced 3d ago" | Removed from the page header. The sync time lives only in the Sync tooltip. |
| "Updated Nov 24, 20:19" | Stays in the page header. |
| "..." menu | Stays in the page header (Manage groups, Show archived, Check now). |
| Table footer | Keywords only: hidden when it would show only the count. It stays when it has page controls (the All keywords view with server paging) or a note. Other tables keep their footer until the owner reviews them one by one. |

## Competitor rank columns

Every competitor rank column is hidden by default (`useCompetitorColumns` in
`features/rankings/rank-columns.tsx`: `defaultVisible: false` for all, not only after the first). They stay in
the column chooser. The Brands column already lists every competitor that ranks. Saved column choices are
left as they are. Update the test that expects the first competitor visible.

## Keyword drawer (same branch)

| Topic | Decision |
|---|---|
| "Groups and tags" card | Removed from the drawer (`links-section.tsx` and its `links` edit section). Tags stay editable through the table's bulk action Add tags. |
| "Configuration history" card | Removed from the drawer (`history-section.tsx`). Nothing editable is lost. |
| Group chip | Next to the keyword in the drawer header (the header's `badges` slot or beside the title): the first group's name, then a muted "+N" when the keyword is in more groups, with every group named in the tooltip. |
| Chip click | Opens the group picker the card used (`groups/group-picker.tsx`) to move this keyword to another group, and saves the same way the card did. |
| "Tracking" card | Removed. The drawer's "..." menu gets "Edit tracking settings", which opens a dialog with the card's existing edit form (target URL, priority, intent, funnel stage, schedule). Depth stays on the header chip. |
| "Competitors" card | Lists the brands that rank for the keyword, best rank first, with the rank (the Brands column's data, `rankedBrands()`). No explanation line, no Edit. The per-keyword competitor override loses its only UI; the API keeps it. |
| Ranking pages popover | No heading, no footer note. The link icon always opens the popover, with one page or several; the URLs inside are the links. |
| Rank history chart | No "Top 3" / "Top 20" labels at the right edge; the dashed threshold lines stay unlabelled. |
| No group | No chip. Grouping such a keyword happens through the bulk action Move to group. |

Remove the code and strings the two cards leave unused, including their queries in `inspector-queries.ts` if nothing else reads them, and their tests.

## Top bar order on Keywords

Left to right after the breadcrumb: location (India), Sync, Export, Add, then the shell's own controls
(notifications, help, account). Page controls go through `TopBarPortal` (`components/app/shell/top-bar-slot.tsx`),
which Keywords already uses for the location.

## Where the code is

- `apps/web/src/features/rankings/rankings-screen.tsx`: `exportMenu`, `addControl`, `headerActions`,
  the `TopBarPortal`, the `PageHeader` call and the `DataTable` props.
- `apps/web/src/components/app/status/sync-status.tsx`: shared by Traffic, Internal links, Monitoring,
  Integrations and the AI visibility referrals card. Do not change how those pages look. Add a compact
  icon form, or build the Keywords button from `useProductSync`'s output, whichever is smaller.
- `apps/web/src/components/app/data-table/data-table.tsx` and `table-footer.tsx`: add an opt-in prop so
  that a table can drop a count-only footer. Default behaviour stays the same for every other table.
- `apps/web/messages/en.json`: new tooltip and label strings. Check `docs/glossary/final-list.md` first.
- Design preview: `apps/web/design-preview/kw-grouped*.js` and the top bar in `index.html` (after the
  preview parity branch has landed).

## Acceptance criteria

1. On Keywords at 1440 px the top bar shows India, Sync, Export and Add as described, and the page header
   no longer shows Sync now, Export, Add keywords or "Synced 3d ago".
2. Icon-only buttons have an accessible name and a tooltip: "Sync Search Console", "Export", "Add keywords".
   Their menus open with a click, Enter or Space, close with Escape and return focus to the button.
3. Add keeps today's permissions: no item a viewer cannot use. A user who may only import sees only
   Import from file. A user who may do neither sees no Add button.
4. Sync keeps its busy state, its wait reason in the tooltip and its status announcement.
5. The header's first row fits the counts, the device switch, the Updated time and "..." with Filter on the
   same line at 1440 px where space allows.
6. The Keywords footer is gone in By group and in All keywords without paging, and present with paging.
7. Other pages that use `SyncStatus` or `DataTable` look exactly as before.
8. At 768 px and 375 px the top bar does not overflow: the breadcrumb truncates first.
9. The design preview's Keywords page, top bar and keyword drawer show the same result.
10. The keyword drawer has no "Groups and tags" or "Configuration history" card. The header shows the group
    chip as described, and a picked group is saved and shown in the table without a reload.
11. Checks: `pnpm lint`, `pnpm typecheck`, vitest on the touched tests and the glossary test, prettier on
    changed files, and the Keywords e2e specs that name these buttons, run one at a time.
