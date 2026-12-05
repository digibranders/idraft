# One table style everywhere: 14 px cells, as on Keywords

Owner request, 2026-12-05: every table in the app (Keywords, Cannibalization, Prompts, Pages, Citations,
Competitors, Internal links, Site footprint, Fan-out, settings tables, and the tables inside cards and
drawers) uses the type the owner set on Keywords. Preview first for the owner's review, then the app.

## The style (from the Keywords review)

| Part | Style |
|---|---|
| Body cell text | 14 px / 20, regular (400), current colours |
| Group, subtotal and folder rows | 14 px / 20, medium (500), dark (`foreground`) |
| Column headers | 12 px / 16, uppercase, as today (`type-table-header`) |
| Small markers: rank change ("↑1"), link count, AIO "#1", intent letters, badges, chips | Unchanged (12 px) |
| Second lines inside a cell | 14 px / 20 too (owner, 2026-12-05), in the secondary colour they have today |
| Table toolbar and footer | Unchanged |

## Approach

1. **Change the shared styles, not each table.**
   - `type-table` becomes 14/20/400 and `type-table-strong` becomes 14/20/500.
   - In the app this is `apps/web/src/styles/globals.css`; in the preview, `apps/web/design-preview/preview.css`.
   - Then audit every use: about 138 in the app and 233 in the preview.
   - A use that is not table body text (a chip, a caption, a small list) moves to the style it should have,
     usually `type-label`, so it does not grow by accident.
2. **Keywords.** On the Keywords branch (`claude/recursing-kare-c7bd71`) Keywords switched its cells to
   `type-body`. Once `type-table` is 14 px, Keywords goes back to `type-table`, so there is one source.
3. **Plain HTML tables.** The 37 `<table>` elements outside `DataTable` get the same styles.
4. **Widths and heights.**
   - At 1440 px and 1130 px, check every table for new truncation, wrapping or overflow.
   - Widen a column only where its main content now truncates badly, and list each change.
   - Row heights stay as they are (32 px rows fit 20 px lines).
5. **Docs.** Update `DESIGN_SYSTEM.md`, `docs/design-system/` (the typography page and `12-tables.md`) and
   `AI_DEVELOPMENT_UI_RULES.md` to the new table scale.

## Order

- Start after the Keywords redesign is merged to `develop`, because it touches the same Keywords cells.
- Run it before or after the preview parity batches, never at the same time: it edits `preview.css` and
  every page's tables.
- Preview, then app, in one session (owner, 2026-12-05: build both without a review stop), with screenshots
  of every page's tables at 1440 px in the report.

## Checks (app step)

- lint, typecheck;
- vitest on the touched tests plus the glossary test;
- prettier;
- the e2e specs of pages whose table widths changed, one at a time;
- the preview `.check.mjs` files.
