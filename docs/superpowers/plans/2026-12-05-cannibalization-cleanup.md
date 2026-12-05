# Cannibalization page: no summary strip, no table footer

Owner request, 2026-12-05. Preview first for the owner's review, then the app.

## Changes

1. **Summary strip removed.** Remove the six-cell strip above the table: "Keywords with a conflict",
   "Likely cannibalization", "Co-ranking", "Unstable page", "Search volume at risk", "Typical rank gap". In the
   app it is `features/cannibalization/cann-strip.tsx`. It is display only, so no filter or behaviour is lost.
   The toolbar's chips (All keywords, Conflicts, Likely, Early signs) keep their counts.
2. **Table footer removed.** Remove the footer row: the count ("38 keywords"), the "N too early to judge"
   clause and the freshness ("Updated Nov 26 · daily checks"). In the app it is the footer of
   `features/cannibalization/cann-panel.tsx` (`footerText`, `updated`). The freshness is removed entirely
   (owner, 2026-12-05): the page does not show when the checks last ran, in the toolbar or anywhere else.
3. **Code that becomes unused.** Delete the strings, model fields and tests that only served these two parts:
   `cann-strip.tsx`, the strip's numbers in `cann-model.ts` if nothing else reads them, and the
   footer-text builders. Keep anything the export or the drawer still uses.

## Design preview

`apps/web/design-preview/canni.js`: the same two removals. The preview uses Eventus data.

## Order

Start after the preview parity batch 1c session finishes, because it edits the Cannibalization drawer in the
same preview files.

## Checks

- lint, typecheck;
- vitest on the touched Cannibalization tests and the glossary test;
- prettier;
- the Cannibalization e2e spec on its own;
- `canni-data.check.mjs` for the preview.

## Keyword drawer (owner, 2026-12-05)

4. **Card removed:** "What the checks show" (Rank gap, Switches, Together).
5. **Card removed:** "Possible causes to check".
6. **Tab removed:** Timeline. The tabs are Evidence and Notes.
7. **Footer removed** from "Your pages for this keyword": the Search Console note and the "Plan a merge or
   redirect" and "Open the SERP snapshot" links. Code that other screens use for those flows stays. Only
   the links leave this drawer.
