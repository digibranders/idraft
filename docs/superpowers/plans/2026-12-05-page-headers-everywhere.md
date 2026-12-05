# Every page gets the Keywords header

Owner request, 2026-12-05: every page takes the header pattern set on Keywords
(`2026-12-05-keywords-header-to-top-bar.md`). Cannibalization comes first, then the other pages one at a
time. Each page is built in the design preview first for the owner's review, then in the app.

## The principle (owner, 2026-12-05)

The whole app looks the same everywhere. Every control that recurs across pages lives in the top bar, on
every page that has it: import and export, the date or period picker, the country or location, sync and
add. The page header below the top bar holds only what is specific to the page's data: the counts strip,
the device toggle, the Filter bar, the "Updated" date and the "…" menu.

## Fixed top bar order

From left to right after the breadcrumb, showing only the controls the page has:

1. **Location (country):** the chip, or the select when there is a choice.
2. **Period:** the date range button.
3. **Sync:** icon button.
4. **Import:** icon button (`Upload`), only on pages with import and no Add menu.
5. **Export:** icon button (`Download`), with its menu.
6. **Add:** the primary icon button (`Plus`), whose menu includes import where the page has it.
7. **Shell controls:** notifications, theme (at 1440 px and wider), help, account.

## The pattern

| Part | Rule |
|---|---|
| Page actions: Import, Export, Sync, Add | Move to the top bar as icon-only buttons, after the location and period controls, before notifications, help and account. Each opens its menu when it has more than one option (Export: Excel and CSV; Add: add and import). Every one has an accessible name and a tooltip. Add is the primary button. |
| Device | The desktop and mobile icon toggle used on Keywords (`KeywordDeviceControl`'s look), not a select. |
| Filters | The Keywords "+ Filter" bar (`FilterBar`). Selects that only narrow the rows (for example a group) become filters in it. |
| Period | A page with a period shows it in the top bar, as the period button AI visibility already uses. |
| Freshness and sync text | No "Synced …" text in the header. The sync time goes into the Sync button's tooltip. |
| Header row | What stays: the counts strip where the page has one, the device toggle, Filter, the "Updated …" date where kept, and the "…" menu. |

## Cannibalization (first)

Its header today: Device select, Group select, "Last 30 days" select, Export button. Owner decisions:

- The Device select becomes the desktop and mobile icon toggle.
- The Group select becomes a filter in "+ Filter".
- The period moves to the top bar as the period button.
- Export moves to the top bar as an icon button with its menu.
- Together with `2026-12-05-cannibalization-cleanup.md` (no summary strip, no footer).

## The other pages (in order, one at a time after Cannibalization is approved)

Prompts, AI visibility, Citations, Site footprint, Fan-out queries, Insights, Pages, Issues, Internal links,
Competitors, Reports. For each page, list its header controls and map each one to the pattern before
building. Anything the pattern does not settle goes to the owner as a question.

## Shared component

`apps/web/src/components/app/shell/top-bar-actions.tsx` holds the icon buttons and their menus (Sync, Import,
Export, Add) in the fixed order. Keywords and Cannibalization use it first; every other page uses it. No page
builds its own.

## App step

- Build on the Keywords redesign's top bar pieces once that branch is merged (the icon buttons and their
  menus, through `TopBarPortal`), so every page shares one implementation.
- Before the app step of the second page, extract shared parts where two pages repeat the same code.
