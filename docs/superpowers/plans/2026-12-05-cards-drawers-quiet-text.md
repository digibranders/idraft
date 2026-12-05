# Cards and drawers: explanations into the (i) tooltip, no footnotes, no advice blocks

Owner request, 2026-12-05. It applies to every drawer and every card on every page of the app, then to the
design preview.

## Rules

1. **Explanations go into the (i) tooltip.** A fixed sentence under or beside a card or section heading
   that only explains (for example "Rank checks compare this keyword against these competitors.", "Lower is
   better") moves into the heading's (i) info tooltip. If the heading has no (i) yet, it gets one. If it has
   one, the sentence joins the tooltip's text.
2. **No footnotes.** Source, method and caveat notes at the bottom of a card or drawer section are removed,
   not moved. Example: the Cannibalization drawer's "Search Console, Oct 31 to Nov 29, 2026. Shares are
   among these pages. A search that shows two of them counts for each, so the rows do not add up to the
   keyword's total."
3. **No advice blocks.** Sections that suggest what to check or why something happens are removed, for
   example "Possible causes to check" in the Cannibalization drawer.
4. **Kept:**
   - Live data lines beside headings ("12 ranked checks", "2 pages", "Last 90 days · 30 checks, 29 ranked").
   - Empty-state reasons.
   - Error messages.
   - Action links such as "Plan a merge or redirect".
5. **Out of scope:** settings pages, forms and field help text.

## Phase 1: inventory (read-only)

List every candidate in `apps/web/src` (drawers under `components/app/inspector` and each feature's
inspector, page cards, chart cards, panels). For each one give:
- page or drawer, and the card or section;
- file and line;
- the text;
- the rule it falls under (1, 2, 3, or keep, with the reason);
- the design preview counterpart file, if any.

Start from `grep 'className="type-meta' features components/app`; there are about 142 hits, not all in
scope. The owner signs off the list before Phase 2. Borderline items get flagged rather than decided.

## Phase 2: apply (after sign-off)

1. Add the rule to `DESIGN_SYSTEM.md`, `AI_DEVELOPMENT_UI_RULES.md` and the design-system pages that
   describe card and section anatomy, so new work follows it.
2. Give `InspectorSection` (`components/app/inspector/inspector-section.tsx`) the same info tooltip the
   chart cards use (`components/app/chart/card-info.tsx`), so moving a sentence is a prop change. Reuse,
   don't build a second info button.
3. Apply the inventory feature by feature, in small commits. Delete strings, code and tests that become
   unused. Update tests that read the moved text: they now find it in the tooltip.
4. Checks: lint, typecheck, vitest on the touched tests plus the glossary test, prettier, and the e2e specs
   of the touched pages, one at a time.

## Phase 3: design preview

Apply the same inventory to the preview's cards and drawers.

## Order with other work

It touches almost every drawer, including the keyword and prompt drawers that the Keywords redesign and the
Notes plan change. Run Phase 1 at any time (read-only). Run Phase 2 after the Keywords redesign and before
Notes phase 2, or the other way round, but never at the same time as either.
