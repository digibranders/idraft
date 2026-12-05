# Excel export everywhere: research brief

Owner request, 2026-12-05: every Export button in the app offers a properly styled Excel workbook, not only
CSV. Rough shape the owner described:
- the page's groups as worksheets of one workbook;
- the KPIs at the top of each sheet;
- the values below, styled.

This document starts as the brief for a research and discussion session. That session writes the design
into `docs/superpowers/specs/2026-12-05-excel-export-design.md` for the owner to approve before anything is
built.

## Questions the research answers

1. Every Export in the app and the preview: page, what it exports today (CSV, XLSX), the columns, and where
   the code is. Keywords already builds a workbook (`lib/export/export-file.ts`, `buildWorkbook`, `export-colors`).
2. What the existing workbook code does (library, styling, sheets, context rows) and what it lacks for the
   owner's shape.
3. Per page: the natural sheet split (groups, tabs, competitors, engines…), the KPIs for the top, and the
   columns with their formats (numbers, percentages, dates, links).
4. One workbook style guide: fonts, header fills, number formats, frozen header rows, column widths, KPI
   block layout, sheet naming, brand colours from the design tokens.
5. Limits: very large exports, server-side or client-side generation, file size, and how it is tested.
6. A phased build plan: which pages first, and the shared module every page uses.
