# Dates without the time

Owner request, 2026-12-05: wherever the app shows a date with a time ("Updated Nov 4, 06:12", "Oct 31,
2026 · 20:48 GMT+5:30" in drawers), it shows the date only. The design preview follows.

## Decisions

The owner confirmed all four on 2026-12-05.

| Topic | Default |
|---|---|
| What shows | The date only: "Nov 4". It gains the year when the year is not the current one: "Nov 4, 2025". Drawers and detail views: "Oct 31, 2026". |
| The time | On hover: the date's tooltip (or `title` on `<time>`) gives the full date, time and zone, for example "Oct 31, 2026, 20:48 GMT+5:30". Nothing is lost. |
| Logs | Runs (ops), alert events (the bell and alert rules), sign-in sessions in account security, and notes keep the time, because several entries can share a day. |
| Relative labels | Under 7 days they stay relative ("just now", "12m ago", "3h ago", "2d ago"). After 7 days they show the date only. |

## Where

Nearly every case goes through three helpers in `apps/web/src/lib/format/date.ts`:

- `formatTableDateTime`: 28 calls in 26 files.
- `formatDetailDateTime`: 25 calls in 18 files.
- `formatRelative`: 19 calls, and its fallback after 7 days.

`formatTime` (3 calls) and `timeZoneAbbreviation` (2) are used for the logs and stay.

## Approach

1. **Helpers.** Change `formatRelative`'s fallback to the date. Make the table and detail helpers return the
   date. Add one helper that gives the full date, time and zone for the tooltip.
2. **Logs.** The four log areas switch to an explicit date-and-time helper, so they keep the time.
3. **Tooltip.** Give each date a tooltip or `title` with the full timestamp. Where a date already sits in a
   `<time dateTime>`, add the title there.
4. **Tests.** Update the tests that assert the old strings. Update the e2e specs that read dates.
5. **Design preview.** About 10 preview files format times. Make the same change there.

## Order

It touches `features/rankings/*` as the Keywords redesign does. Run it after that redesign is merged, as one
session, and before the cards cleanup applies its changes.

## Checks

- lint, typecheck;
- vitest on the touched tests plus the format tests and the glossary test;
- prettier;
- the e2e specs that assert dates, one at a time.
