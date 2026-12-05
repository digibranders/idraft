# Date range presets, web (phase 2): plan

Spec: `docs/superpowers/specs/2026-12-05-date-range-presets-design.md` (2, 4.1, 4.2, 4.4, 4.5, phase 2). Phase 1 (backend compare) is on `develop`.

1. Regenerate the API client (`pnpm gen:api`), own commit. Done.
2. Glossary first: `terms.md` P14 family and `final-list.md` get This month, Last month, Last 30 days, Last 90 days.
3. Model, test first (`range-model.test.ts`, `business-date.test.ts`): presets `this_month`, `last_month`, `30d`, `90d`; default `30d`; `resolveRange` from `today`; one `compareRange` (the backend rule of `previous_window`); old links `win=7d|28d` read as Last 30 days with no dropped message, `window=7|28|90` through the legacy key; `CEILING_RANGE_DAYS` replaces every `MAX_DAYS = 92` in the pages.
4. Picker and hook: labels with dates in each option, messages under `common.dateRange`, `dropped*` messages without "28 days".
5. Pages: AI Overview, Prompts (compare on), Competitors, Fan-out, Page search and Monitoring (end on the last final Search Console day, default Last 30 days, dates the backend used), Traffic (shared picker), keyword rank history (90, 180, 365).
6. Period across pages: `win`, `from`, `to` carried by navigation links between pages that use the picker.
7. Data edge: This month on days 1 to 3 on Search Console pages says when the data starts.
8. Strings and docs (`en.json`, design-system 10, 11, 13, frontend spec 258).
9. Design preview: top bar picker, Traffic, Page performance.
10. Light checks only: vitest on changed files and `src/lib/glossary`, eslint and prettier on changed files, one `pnpm typecheck`.
